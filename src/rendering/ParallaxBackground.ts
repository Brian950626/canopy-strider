/**
 * Background of the greatwood, all procedural unless there are pictures for it:
 * - sky in the biome's background colour;
 * - 5 parallax layers of distant giant trunks with foliage clumps. Each layer's tile is drawn
 *   once in white and tiled with shared GraphicsContexts; every frame only its tint (between
 *   far and near silhouette colours, fogged toward the sky with depth) and offset change;
 * - god rays: slanted additive light shafts that sway slowly, brightness per biome;
 * - ambient particles (AmbientParticles) drawn in world space: fireflies, petals, spores,
 *   cloud puffs, in the biome's particle colour.
 * Pictures (BackdropPictures), where there are any, take the place of the silhouettes at their
 * depth. In wireframe mode only the sky is left, so the outlines in front of it are easy to see.
 * `view` goes behind the world (screen space); `particleView` goes inside the world.
 */
import { Container, Graphics, GraphicsContext } from 'pixi.js';
import type { PictureSource } from '../assets/AssetLoader';
import type { RenderConfig } from '../config';
import { lerpColor } from '../core/Color';
import { SeededRandom } from '../core/SeededRandom';
import type { BiomeSample } from '../world/BiomeManager';
import type { SpeciesShare } from '../world/EndlessWorld';
import type { AmbientParticles } from './AmbientParticles';
import { BackdropPictures } from './BackdropPictures';

interface Layer {
  context: GraphicsContext;
  /** The layer's own container, so tiles added later stay behind every nearer layer. */
  root: Container;
  tiles: Graphics[];
  depth: number;
}

/** Decorrelates the silhouettes from the tree, which shares the world seed. */
const SILHOUETTE_SALT = 0x5117;
/** Safety floor for the tile size so a slider at 0 cannot ask for millions of tiles. */
const MIN_TILE = 100;
/** Relative sizes of the stacked ellipses in a cloud puff (shape, not a tuning value). */
const PUFF_RINGS = [1, 0.7, 0.45] as const;

export class ParallaxBackground {
  readonly view = new Container({ label: 'parallax' });
  readonly particleView = new Graphics({ label: 'ambient-particles' });
  private readonly sky = new Graphics({ label: 'sky' });
  private readonly layerRoot = new Container({ label: 'silhouettes' });
  private readonly rays = new Graphics({ label: 'god-rays' });
  private readonly backdrop: BackdropPictures | null;
  private layers: Layer[] = [];

  constructor(
    private readonly style: RenderConfig,
    private seed: number,
    private readonly pictures: PictureSource | null = null,
  ) {
    this.rays.blendMode = 'add';
    this.backdrop = pictures && new BackdropPictures(pictures);
    this.view.addChild(this.sky, this.layerRoot);
    if (this.backdrop) this.view.addChild(this.backdrop.atmosphere, this.backdrop.veil);
    this.view.addChild(this.rays);
    this.rebuild();
  }

  /** Regenerate the silhouettes (parallax settings changed, or a new world seed). */
  rebuild(seed = this.seed): void {
    this.seed = seed;
    for (const layer of this.layers) {
      layer.root.destroy({ children: true });
      layer.context.destroy();
    }
    this.layers = [];
    const p = this.style.parallax;
    const { width: tileW, height: tileH } = tileSize(p);
    const count = Math.max(1, Math.round(p.layers));
    const rng = new SeededRandom(this.seed ^ SILHOUETTE_SALT);
    for (let i = 0; i < count; i++) {
      const depth = count === 1 ? 1 : i / (count - 1); // 0 far .. 1 near
      const scale = 0.4 + 0.6 * depth;
      const context = new GraphicsContext();
      const trees = Math.max(1, Math.round(p.treesPerTile));
      for (let t = 0; t < trees; t++) {
        const x = ((t + rng.range(0.1, 0.9)) / trees) * tileW;
        const w = rng.range(p.trunkWidthMin, p.trunkWidthMax) * scale;
        context.rect(x - w / 2, 0, w, tileH).fill(0xffffff);
        const clumps = Math.max(0, Math.round(p.foliageClumps));
        for (let c = 0; c < clumps; c++) {
          const cy = rng.range(0, tileH);
          const r = p.foliageSize * scale * rng.range(0.6, 1.2);
          const side = rng.chance(0.5) ? 1 : -1;
          context.ellipse(x + side * (w / 2 + r * 0.6), cy, r, r * 0.55).fill(0xffffff);
        }
      }
      const root = new Container({ label: `silhouette-layer-${i}` });
      this.layers.push({ context, root, tiles: [], depth });
    }
    // Far to near; a picture layer goes in front of the silhouettes at its own depth.
    const views = [...this.layers.map((l) => ({ depth: l.depth, view: l.root })), ...(this.backdrop?.planes ?? [])];
    this.layerRoot.removeChildren();
    for (const { view } of views.sort((a, b) => a.depth - b.depth)) this.layerRoot.addChild(view);
  }

  /** `species`: the trees around the camera, for the pictures of their theme. */
  render(
    screenW: number,
    screenH: number,
    camX: number,
    camAltitude: number,
    sample: BiomeSample,
    time: number,
    species: readonly SpeciesShare[] = [],
  ): void {
    const p = this.style.parallax;
    const pal = sample.palette;
    this.sky.clear().rect(0, 0, screenW, screenH).fill(pal.background);
    const wireframe = this.pictures?.mode === 'wireframe';
    this.layerRoot.visible = this.rays.visible = !wireframe;

    /** Scroll speed and colour of a silhouette at `depth`. */
    const lookAt = (depth: number) => ({
      factor: p.factorFar + (p.factorNear - p.factorFar) * depth,
      tint: lerpColor(lerpColor(pal.farSilhouette, pal.nearSilhouette, depth), pal.background, p.fogMix * (1 - depth)),
    });
    if (this.backdrop && this.pictures) {
      const speciesLook = lookAt(this.pictures.config.background.species.depth);
      this.backdrop.render({ screenW, screenH, camX, camAltitude, time, sample, species, speciesLook });
    }

    const { width: tileW, height: tileH } = tileSize(p);
    const cols = Math.ceil(Math.max(screenW, 0) / tileW) + 1;
    const rows = Math.ceil(Math.max(screenH, 0) / tileH) + 1;
    for (const layer of this.layers) {
      layer.root.alpha = this.backdrop?.silhouetteAlpha(layer.depth) ?? 1;
      layer.root.visible = layer.root.alpha > 0;
      while (layer.tiles.length < cols * rows) {
        const tile = new Graphics(layer.context);
        layer.tiles.push(tile);
        layer.root.addChild(tile);
      }
      const { factor, tint } = lookAt(layer.depth);
      const ox = mod(-camX * factor, tileW) - tileW;
      const oy = mod(camAltitude * factor, tileH) - tileH;
      layer.tiles.forEach((tile, k) => {
        tile.visible = k < cols * rows;
        tile.tint = tint;
        tile.position.set(ox + (k % cols) * tileW, oy + Math.floor(k / cols) * tileH);
      });
    }

    const r = this.style.rays;
    const g = this.rays.clear();
    const alpha = r.alpha * sample.atmosphere.rayIntensity;
    if (alpha <= 0.001) return;
    const n = Math.max(0, Math.round(r.count));
    for (let i = 0; i < n; i++) {
      const x = screenW / 2 + (i - (n - 1) / 2) * (r.spread / Math.max(n, 1)) + Math.sin(time * r.swaySpeed * Math.PI * 2 + i * 1.7) * r.swayAmount;
      const drift = r.slant * screenH;
      g.poly([x - r.width * 0.3, 0, x + r.width * 0.3, 0, x + drift + r.width, screenH, x + drift - r.width, screenH]).fill({
        color: pal.rays,
        alpha: alpha * (0.6 + 0.4 * Math.sin(time * r.swaySpeed * 3 + i)),
      });
    }
  }

  /** Draw the ambient particles (world space). */
  renderParticles(particles: AmbientParticles, sample: BiomeSample): void {
    const s = this.style.particles;
    const g = this.particleView.clear();
    const color = sample.palette.particle;
    const t = particles.clock;
    for (const q of particles.list) {
      switch (q.kind) {
        case 'fireflies': {
          const blink = 0.5 + 0.5 * Math.sin(t * s.fireflyBlink * Math.PI * 2 + q.phase);
          g.circle(q.x, q.y, s.fireflySize * 2.2).fill({ color, alpha: s.alpha * blink * 0.25 });
          g.circle(q.x, q.y, s.fireflySize).fill({ color, alpha: s.alpha * blink });
          break;
        }
        case 'petals':
          g.ellipse(q.x, q.y, s.petalSize, s.petalSize * (0.4 + 0.3 * Math.sin(t * 3 + q.phase))).fill({ color, alpha: s.alpha });
          break;
        case 'spores':
          g.circle(q.x, q.y, s.sporeSize).fill({ color, alpha: s.alpha * 0.8 });
          break;
        case 'clouds': {
          // Soft puff: three stacked ellipses, widest and faintest outside.
          const r = s.cloudSize * (0.7 + 0.3 * Math.sin(q.phase));
          for (const k of PUFF_RINGS) g.ellipse(q.x, q.y, r * k * 1.6, r * k * 0.6).fill({ color, alpha: s.cloudAlpha });
          break;
        }
      }
    }
  }
}

function tileSize(p: RenderConfig['parallax']): { width: number; height: number } {
  return { width: Math.max(p.tileWidth, MIN_TILE), height: Math.max(p.tileHeight, MIN_TILE) };
}

function mod(value: number, size: number): number {
  const m = Math.max(size, 1);
  return ((value % m) + m) % m;
}
