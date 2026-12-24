/**
 * The optional pictures of the background (assets.config.json `background`), all behind the tree:
 * - per biome a far and a mid layer, each standing in for the drawn silhouettes at its depth;
 * - per species a theme layer over them, in the colours the silhouettes have at its depth;
 * - per biome an atmosphere (mist, light) that drifts by in front of them.
 *
 * Pictures crossfade at the same altitudes as the biome's colours. A slot without a picture
 * shows nothing here, and the drawn silhouettes stay.
 *
 * The tree must stay readable over any picture, so they are darkened to `brightness` and lie
 * under a veil in the biome's background colour (`haze`): even a white one ends up dark enough
 * for the anchors. Every frame only their place, size and colour change.
 */
import { Container, Sprite, Texture, TilingSprite } from 'pixi.js';
import type { PictureSource } from '../assets/AssetLoader';
import { biomeSlot, speciesPicture } from '../assets/AssetManifest';
import type { BiomeLayer } from '../config';
import { clamp } from '../core/MathUtils';
import type { BandShare, BiomeSample } from '../world/BiomeManager';
import type { SpeciesShare } from '../world/EndlessWorld';

export interface BackdropView {
  screenW: number;
  screenH: number;
  camX: number;
  camAltitude: number;
  time: number;
  sample: BiomeSample;
  species: readonly SpeciesShare[];
  /** How the silhouettes look at the species layer's depth. */
  speciesLook: { factor: number; tint: number };
}

/** Where a repeating picture's right side meets its left, in screen px, and how much of that picture shows. */
export interface Seam {
  x: number;
  alpha: number;
}

/** Px (of the screen, and of the picture) kept out of sight past its top and bottom, where it blends into its other end. */
const EDGE = 2;
/** From this share on, pictures cover a layer completely. */
const FULL = 1 - 1e-6;
/** Safety floor for the species tile size, not a tuning parameter. */
const MIN_TILE = 64;

export class BackdropPictures {
  readonly atmosphere = new Container({ label: 'atmosphere-pictures' });
  /** Over every picture, under the tree. */
  readonly veil = new Sprite({ label: 'picture-veil', texture: Texture.WHITE, visible: false });
  private readonly far = new Container<TilingSprite>({ label: 'far-pictures' });
  private readonly mid = new Container<TilingSprite>({ label: 'mid-pictures' });
  private readonly species = new Container<TilingSprite>({ label: 'species-pictures' });
  /** Share of the view, 0 to 1, that pictures cover in each layer. */
  private readonly cover = { far: 0, mid: 0, atmosphere: 0 };
  /** Seams of the far pictures in view, after `render`: few pictures really fit onto themselves. */
  readonly seams: Seam[] = [];

  constructor(private readonly source: PictureSource) {}

  /** The layers that go between the drawn silhouettes, back to front: each just in front of those at its `depth`. */
  get planes(): { depth: number; view: Container }[] {
    const { far, mid, species } = this.source.config.background;
    return [
      { depth: far.toDepth, view: this.far },
      { depth: mid.toDepth, view: this.mid },
      { depth: species.depth, view: this.species },
    ];
  }

  /** Where the far pictures are: their seams are covered right in front of them. */
  get farView(): Container {
    return this.far;
  }

  /** Opacity left for the drawn silhouettes at `depth` (0 far, 1 near), after `render`. */
  silhouetteAlpha(depth: number): number {
    for (const layer of ['far', 'mid'] as const) {
      const { fromDepth, toDepth } = this.source.config.background[layer];
      if (depth < fromDepth || depth > toDepth) continue;
      if (this.cover[layer] >= FULL) return 0;
      // An opaque picture lies over them; one with gaps has to take their place.
      return this.isOpaque(layer) ? 1 : 1 - this.cover[layer];
    }
    return 1;
  }

  render(v: BackdropView): void {
    const { far, mid, atmosphere, haze, seamCover } = this.source.config.background;
    this.seams.length = 0;
    for (const [layer, root, factor] of [['far', this.far, far.factor], ['mid', this.mid, mid.factor]] as const) {
      this.drawBands(layer, root, v, 1, (sprite, band) => {
        // As tall as the screen plus what the layer scrolls while the band is in view: climbing
        // moves from its bottom to its top and never past either, whatever the screen's size.
        const travel = Math.max(factor, 0) * band.span;
        const edge = fitHeight(sprite, v.screenH + travel);
        sprite.tilePosition.set(-v.camX * factor, band.progress * travel - travel - edge);
        if (layer !== 'far' || !(seamCover > 0)) return;
        const period = Math.max(sprite.texture.width * sprite.tileScale.x, MIN_TILE);
        const first = Math.ceil((-seamCover / 2 - sprite.tilePosition.x) / period);
        for (let x = sprite.tilePosition.x + first * period; x < v.screenW + seamCover / 2; x += period) this.seams.push({ x, alpha: band.weight });
      });
    }
    this.drawBands('atmosphere', this.atmosphere as Container<TilingSprite>, v, atmosphere.alpha, (sprite) => {
      const edge = fitHeight(sprite, v.screenH);
      sprite.tilePosition.set(-v.camX * atmosphere.factor + v.time * atmosphere.driftSpeed, -edge);
    });
    this.drawSpecies(v);

    const covered = Math.max(this.cover.far, this.cover.mid, this.cover.atmosphere);
    this.veil.visible = covered > 0;
    this.veil.alpha = clamp(haze, 0, 1) * covered;
    this.veil.tint = v.sample.palette.background;
    this.veil.setSize(v.screenW, v.screenH);
  }

  /** A biome layer: one screen-filling picture for each band in view that has one. */
  private drawBands(
    layer: BiomeLayer,
    root: Container<TilingSprite>,
    v: BackdropView,
    alpha: number,
    place: (sprite: TilingSprite, band: BandShare) => void,
  ): void {
    const shown = v.sample.bands.flatMap((band) => {
      const texture = band.weight > 0 ? this.source.texture(biomeSlot(band.id, layer)) : null;
      return texture ? [{ band, texture }] : [];
    });
    const covered = Math.min(shown.reduce((sum, { band }) => sum + band.weight, 0), 1);
    this.cover[layer] = covered;
    const level = Math.round(clamp(this.source.config.background.brightness, 0, 1) * 255);
    let under = 1 - covered; // the share of what is behind this picture
    shown.forEach(({ band, texture }, k) => {
      under += band.weight;
      const sprite = tile(root, k, texture, v);
      // Opaque pictures lie on each other, so each shows its share once those above it are drawn;
      // ones with gaps fade by their share, or the lower one would pop out at the end.
      sprite.alpha = alpha * (this.isOpaque(layer) ? Math.min(band.weight / under, 1) : band.weight);
      sprite.tint = (level << 16) | (level << 8) | level;
      place(sprite, band);
    });
    clearFrom(root, shown.length);
  }

  /** The species' theme: tiled both ways at a fixed size, as it runs the whole height of the tree. */
  private drawSpecies(v: BackdropView): void {
    const s = this.source.config.background.species;
    // By picture, not by biome: two half-seen copies of the same one would look fainter than one.
    const shares = new Map<Texture, number>();
    for (const { id, weight } of v.species) {
      for (const band of v.sample.bands) {
        const texture = speciesPicture(this.source, id, 'far', band.id);
        const share = weight * band.weight;
        if (texture && share > 0) shares.set(texture, (shares.get(texture) ?? 0) + share);
      }
    }
    let used = 0;
    for (const [texture, share] of shares) {
      const sprite = tile(this.species, used++, texture, v);
      sprite.alpha = s.alpha * share;
      sprite.tint = v.speciesLook.tint;
      sprite.tileScale.set(Math.max(s.tile, MIN_TILE) / texture.width);
      sprite.tilePosition.set(-v.camX * v.speciesLook.factor, v.camAltitude * v.speciesLook.factor);
    }
    clearFrom(this.species, used);
  }

  private isOpaque(layer: BiomeLayer): boolean {
    return !this.source.config.specs.biomes[layer].transparent;
  }
}

/** The k-th sprite of a layer, showing `texture` over the whole screen. */
function tile(root: Container<TilingSprite>, k: number, texture: Texture, v: BackdropView): TilingSprite {
  const sprite = root.children[k] ?? root.addChild(new TilingSprite());
  sprite.visible = true;
  sprite.texture = texture;
  sprite.setSize(v.screenW, v.screenH);
  return sprite;
}

/** Scale a picture so that `length` px of its height can come into view. Returns how much more there is at each end. */
function fitHeight(sprite: TilingSprite, length: number): number {
  const { height } = sprite.texture;
  const edge = EDGE * Math.max(length / height, 1);
  sprite.tileScale.set((length + edge * 2) / height);
  return edge;
}

/** Hide the sprites left over, and let go of their pictures so those can be freed. */
function clearFrom(root: Container<TilingSprite>, used: number): void {
  for (let k = used; k < root.children.length; k++) {
    const sprite = root.children[k]!;
    sprite.visible = false;
    sprite.texture = Texture.EMPTY;
  }
}
