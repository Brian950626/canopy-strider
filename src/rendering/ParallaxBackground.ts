/**
 * Background of the greatwood, all procedural unless there are pictures for it:
 * - sky in the biome's background colour;
 * - 5 parallax layers of distant giant trunks with foliage clumps. Each layer's tile is drawn
 *   once in white, with soft edges, and tiled with shared GraphicsContexts; every frame only its
 *   tint and offset change. The tint lies between the far and near silhouette colours, fogged
 *   toward the sky with depth and then greyed by the air, so the whole background stays quiet
 *   and cool behind the warm bark;
 * - god rays: slanted additive light shafts that sway slowly and fade out to their sides, one
 *   shape that all of them share, brightness per biome;
 * - ambient particles (AmbientParticles) drawn in world space: fireflies, petals and spores in
 *   the biome's particle colour, and soft cloud puffs behind the tree (`cloudView`).
 * Pictures (BackdropPictures), where there are any, take the place of the silhouettes at their
 * depth; a soft trunk hides the seam where a far one repeats. In wireframe mode only the sky is left, so the outlines in front of it are easy to see.
 * `view` goes behind the world (screen space); `cloudView` and `particleView` go inside the world,
 * behind and in front of the tree.
 */
import { Container, Graphics, GraphicsContext } from 'pixi.js';
import type { PictureSource } from '../assets/AssetLoader';
import type { RenderConfig } from '../config';
import { lerpColor, parseHex } from '../core/Color';
import { clamp, lerp } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';
import type { BiomeSample } from '../world/BiomeManager';
import type { SpeciesShare } from '../world/EndlessWorld';
import type { AmbientParticles } from './AmbientParticles';
import { BackdropPictures } from './BackdropPictures';
import { smooth } from './Shading';
import { foliage, FOLIAGE_KINDS } from './Foliage';
import { softEllipse, softFill, softShapes } from './SoftShapes';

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
/** Strips across a light shaft: enough that its fade to the sides has no visible steps. */
const RAY_STRIPS = 24;
/** Softness of the trunks that hide seams: their middle has to stay solid. */
const SEAM_SOFTNESS = 0.7;
/** A cloud puff is a few flat wisps next to each other: [aside, up, size] in puff sizes (shape, not tuning values). */
const PUFF_WISPS = [[0, 0, 1], [-0.9, 0.16, 0.6], [0.8, 0.1, 0.72], [0.25, -0.2, 0.5]] as const;

export class ParallaxBackground {
  readonly view = new Container({ label: 'parallax' });
  readonly particleView = new Graphics({ label: 'ambient-particles' });
  /** The cloud puffs, in world space like the particles but behind the tree: in front they washed out the trunk. */
  readonly cloudView = new Graphics({ label: 'cloud-puffs' });
  private readonly sky = new Graphics({ label: 'sky' });
  private readonly layerRoot = new Container({ label: 'silhouettes' });
  private readonly rays = new Container<Graphics>({ label: 'god-rays' });
  /** One light shaft in white, its top in the middle at 0, 0. */
  private readonly shaft = new GraphicsContext();
  /** What `shaft` was drawn for. */
  private shaftShape = '';
  /** Trunks over the seams of the far pictures; right in front of those once there is one to hide. */
  private readonly covers = new Container<Graphics>({ label: 'seam-covers' });
  private readonly backdrop: BackdropPictures | null;
  /** A soft-edged trunk, 1 px wide and high. */
  private readonly seamTrunk = new GraphicsContext();
  private layers: Layer[] = [];

  constructor(
    private readonly style: RenderConfig,
    private seed: number,
    private readonly pictures: PictureSource | null = null,
  ) {
    this.rays.blendMode = 'add';
    this.seamTrunk.rect(-0.5, 0, 1, 1).fill(softFill(softShapes(SEAM_SOFTNESS).bar, 0xffffff, 1));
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
      const soft = softShapes(lerp(p.softnessFar, p.softnessNear, depth));
      const clumps: { x: number; y: number; r: number }[] = [];
      const boughs: number[][] = [];
      const trees = Math.max(1, Math.round(p.treesPerTile));
      for (let t = 0; t < trees; t++) {
        const x = ((t + rng.range(0.1, 0.9)) / trees) * tileW;
        const w = rng.range(p.trunkWidthMin, p.trunkWidthMax) * scale;
        context.rect(x - (w / 2) * soft.grow, 0, w * soft.grow, tileH);
        const count = Math.max(0, Math.round(p.foliageClumps));
        for (let c = 0; c < count; c++) {
          const r = p.foliageSize * scale * rng.range(0.6, 1.2);
          const cy = rng.range(Math.min(r, tileH / 2), Math.max(tileH - r, tileH / 2)); // whole inside its tile: leaves cut in half would show
          const side = rng.chance(0.5) ? 1 : -1;
          clumps.push({ x: x + side * (w / 2 + r * 0.6), y: cy, r });
          boughs.push(bough(x, cy + r * 0.7, x + side * (w / 2 + r * 1.3), cy - r * 0.1, w * 0.09 + 2));
        }
      }
      const opacity = clamp(p.opacity, 0, 1);
      context.fill(softFill(soft.bar, 0xffffff, opacity));
      // Leaves on thin boughs, not a blurred blob: fine shapes that only get softer with distance.
      for (const shape of boughs) context.poly(shape);
      if (boughs.length > 0) context.fill({ color: 0xffffff, alpha: opacity * lerp(p.fineFar, p.fineNear, depth) });
      for (let kind = 0; kind < FOLIAGE_KINDS; kind++) {
        const mine = clumps.filter((_, k) => k % FOLIAGE_KINDS === kind);
        for (const { x, y, r } of mine) context.rect(x - r, y - r * 0.8, r * 2, r * 1.6);
        if (mine.length > 0) context.fill(softFill(foliage(kind, lerp(1, 0.2, depth)), 0xffffff, opacity * clamp(p.foliageSolid, 0, 1)));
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
    const air = parseHex(p.aerialColor);
    const lookAt = (depth: number) => {
      const fogged = lerpColor(lerpColor(pal.farSilhouette, pal.nearSilhouette, depth), pal.background, p.fogMix * (1 - depth));
      return { factor: lerp(p.factorFar, p.factorNear, depth), tint: lerpColor(fogged, air, lerp(p.aerialFar, p.aerialNear, depth)) };
    };
    if (this.backdrop && this.pictures) {
      const speciesLook = lookAt(this.pictures.config.background.species.depth);
      this.backdrop.render({ screenW, screenH, camX, camAltitude, time, sample, species, speciesLook });
    }

    const { width: tileW, height: tileH } = tileSize(p);
    for (const layer of this.layers) {
      layer.root.alpha = this.backdrop?.silhouetteAlpha(layer.depth) ?? 1;
      layer.root.visible = layer.root.alpha > 0;
      const { factor, tint } = lookAt(layer.depth);
      const { minX, maxX, minY, maxY } = layer.context.bounds;
      const columns = repeats(mod(-camX * factor, tileW), tileW, minX, maxX, screenW);
      const rows = repeats(mod(camAltitude * factor, tileH), tileH, minY, maxY, screenH);
      while (layer.tiles.length < columns.length * rows.length) layer.tiles.push(layer.root.addChild(new Graphics(layer.context)));
      layer.tiles.forEach((tile, k) => {
        tile.visible = k < columns.length * rows.length;
        if (!tile.visible) return;
        tile.tint = tint;
        tile.position.set(columns[k % columns.length]!, rows[Math.floor(k / columns.length)]!);
      });
    }
    if (this.backdrop && this.pictures) this.coverSeams(this.backdrop, screenH, lookAt(this.pictures.config.background.far.toDepth).tint);
    this.shineRays(screenW, screenH, sample, time);
  }

  /** Place the light shafts. Their shape is drawn once: only where they are and how bright changes with every frame. */
  private shineRays(screenW: number, screenH: number, sample: BiomeSample, time: number): void {
    const r = this.style.rays;
    const drift = r.slant * screenH;
    const shape = [screenH, drift, r.width, r.softness].join();
    if (shape !== this.shaftShape) {
      this.shaftShape = shape;
      this.shaft.clear();
      // Side by side, not on top of each other: light this faint would lose its colour to rounding.
      for (let k = 0; k < RAY_STRIPS; k++) {
        const [a, b] = [(2 * k) / RAY_STRIPS - 1, (2 * (k + 1)) / RAY_STRIPS - 1];
        const alpha = r.softness > 0 ? smooth((1 - Math.abs(a + b) / 2) / r.softness) : 1;
        this.shaft.poly([a * r.width * 0.3, 0, b * r.width * 0.3, 0, drift + b * r.width, screenH, drift + a * r.width, screenH]).fill({ color: 0xffffff, alpha });
      }
    }
    const alpha = r.alpha * sample.atmosphere.rayIntensity;
    const n = alpha > 0.001 ? Math.max(0, Math.round(r.count)) : 0;
    while (this.rays.children.length < n) this.rays.addChild(new Graphics(this.shaft));
    this.rays.children.forEach((ray, i) => {
      ray.visible = i < n;
      if (!ray.visible) return;
      ray.x = screenW / 2 + (i - (n - 1) / 2) * (r.spread / n) + Math.sin(time * r.swaySpeed * Math.PI * 2 + i * 1.7) * r.swayAmount;
      ray.alpha = alpha * (0.6 + 0.4 * Math.sin(time * r.swaySpeed * 3 + i));
      ray.tint = sample.palette.rays;
    });
  }

  /** Stand a trunk of the silhouettes' colour in front of each seam of the far pictures, behind everything nearer. */
  private coverSeams({ seams, farView }: BackdropPictures, screenH: number, tint: number): void {
    if (seams.length > 0 && !this.covers.parent) this.layerRoot.addChildAt(this.covers, this.layerRoot.getChildIndex(farView) + 1);
    while (this.covers.children.length < seams.length) this.covers.addChild(new Graphics(this.seamTrunk));
    this.covers.children.forEach((cover, k) => {
      const seam = seams[k];
      cover.visible = seam !== undefined;
      if (!seam) return;
      cover.position.set(seam.x, 0);
      cover.scale.set(this.pictures!.config.background.seamCover, screenH);
      cover.alpha = seam.alpha;
      cover.tint = tint;
    });
  }

  /** Draw the ambient particles (world space). */
  renderParticles(particles: AmbientParticles, sample: BiomeSample): void {
    const s = this.style.particles;
    const g = this.particleView.clear();
    const clouds = this.cloudView.clear();
    const soft = softShapes(1);
    const color = sample.palette.particle;
    const t = particles.clock;
    let puffs = 0;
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
          const r = s.cloudSize * (0.7 + 0.3 * Math.sin(q.phase));
          for (const [aside, up, k] of PUFF_WISPS) softEllipse(clouds, soft, q.x + aside * r, q.y - up * r, r * k * 1.7, r * k * s.cloudFlat);
          puffs++;
          break;
        }
      }
    }
    // One fill for all of them, in the biome's fog colour: haze between the trees, not white discs.
    if (puffs > 0) clouds.fill(softFill(soft.disc, lerpColor(sample.palette.fog, color, s.cloudLight), clamp(s.cloudAlpha, 0, 1)));
  }
}

/** A bough from (x0, y0) in a trunk out to (x1, y1), bent upward, `width` px thick at its base and thin at its tip. */
function bough(x0: number, y0: number, x1: number, y1: number, width: number): number[] {
  const over: number[] = [];
  const under: number[] = [];
  for (let k = 0; k <= 5; k++) {
    const t = k / 5;
    const x = lerp(x0, x1, t);
    const y = lerp(y0, y1, t * (2 - t));
    const half = lerp(width, 1, t) / 2;
    over.push(x, y - half);
    under.unshift(x, y + half);
  }
  return [...over, ...under];
}

function tileSize(p: RenderConfig['parallax']): { width: number; height: number } {
  return { width: Math.max(p.tileWidth, MIN_TILE), height: Math.max(p.tileHeight, MIN_TILE) };
}

/**
 * Where to put a tile that repeats every `size` px, so that all of it that reaches into the screen
 * is there: its shapes span `min` to `max`, and may hang over its edges. `at` is one of the places.
 */
function repeats(at: number, size: number, min: number, max: number, screen: number): number[] {
  const first = Math.ceil((-max - at) / size);
  const last = Math.floor((screen - min - at) / size);
  // Never many more than fill the screen, however small a slider makes the tile.
  const count = clamp(last - first + 1, 0, Math.ceil(Math.max(screen, 0) / size) + 2);
  return Array.from({ length: count }, (_, i) => at + (first + i) * size);
}

function mod(value: number, size: number): number {
  const m = Math.max(size, 1);
  return ((value % m) + m) % m;
}
