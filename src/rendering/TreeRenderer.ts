/**
 * Draws a TreeData with PixiJS v8 Graphics: everything procedural, except the parts there is a
 * picture for (TreePictures).
 *
 * Back to front: canopy (banyan clumps, fir needle tiers), branches, twigs (out to anchors
 * past the tips), aerial roots, trunk, hollows (glow and airflow streaks), swamp, anchors.
 * The canopy sits behind the branches so it never hides a surface to stand on; while pictures
 * are in use those surfaces also get a dark outline and a light top edge, to stand out from
 * whatever the pictures show. The ground has the same top edge, tinted with moss. A tree with `decor.barkTint` has its bark and branch colours mixed
 * toward treeDecor.barkTintColor.
 *
 * In render mode "wireframe" only outlines and the anchors are drawn (TreeWireframe).
 *
 * Geometry is rebuilt only when the tree, palette, pictures or style change (draw()), never per
 * frame; the camera moves the parent container instead.
 */
import { Container, Graphics, Matrix } from 'pixi.js';
import type { GroundConfig, RenderConfig } from '../config';
import { darkenTo, lerpColor, parseHex } from '../core/Color';
import { clamp, TAU } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';
import type { BiomePaletteKey } from '../world/BiomeManager';
import type { Branch, TreeData, TrunkSample } from '../world/TreeGenerator';
import { cylinderShading, mergeBands, smooth, type ShadeBand } from './Shading';
import { softEllipse, softFill, softShapes } from './SoftShapes';
import { TreePictures, type BarkSlice, type TreePictureSource } from './TreePictures';
import { drawWireframe } from './TreeWireframe';

/** Palette as 0xRRGGBB numbers (BiomeManager.sample(altitude).palette). */
export type TreePalette = Record<BiomePaletteKey, number>;
/** Palette for an altitude, so each part of the tree takes the colours of its own band. */
export type PaletteAt = (altitude: number) => TreePalette;

/** Safety floor for trunk.colorBand, not a tuning parameter. */
const MIN_COLOR_BAND = 10;

/** Decorrelates ripple placement from the tree's own random stream. */
const RIPPLE_SEED_SALT = 0x5eed;
/** Decorrelates the silt in the swamp from the tree's own random stream. */
const SILT_SEED_SALT = 0x5117;
/** Decorrelates canopy puff placement from the tree's own random stream. */
const CANOPY_SEED_SALT = 0xc0f1;
/** Safety cap on puffs per canopy clump and streaks per hollow. */
const MAX_PUFFS = 24;
/** Points along each wavy airflow streak. */
const STREAK_POINTS = 12;
/** An opacity this small counts as hidden. */
const HIDDEN = 1e-6;
/** An opacity too small to change any of the 256 levels of a colour. */
const FAINT = 0.5 / 255;
/** How finely soft shading is cut into flat shapes: enough that no step shows. Not tuning parameters. */
const BRANCH_BANDS = 8;
const GROUND_BANDS = 48;
const TREAD_BANDS = 12;
/** Levels (of 256) between two neighbouring bands of the trunk: hardly visible. 1 takes half as long again to build a chunk. */
const TONE_STEP = 2;
/** Shows the lower half of a texture stretched over a rectangle. */
const LOWER_HALF = new Matrix(1, 0, 0, 2, 0, -1);

const WHITE = 0xffffff;
const BLACK = 0x000000;

/** The palette keys the trunk itself is drawn in. */
const TRUNK_KEYS = ['trunk', 'trunkShade', 'trunkHighlight'] as const;
/** The palette keys a bark tint changes (trunk and branches; not sky, swamp or anchors). */
const BARK_KEYS = ['trunk', 'trunkShade', 'trunkHighlight', 'bark', 'branch', 'branchShade'] as const;

/**
 * Anchor dot, ring and ring width in world px at camera `zoom`: the configured world size,
 * but never under the minimum screen size, so the grapple route stays readable zoomed out.
 */
export function anchorSize(style: RenderConfig['anchor'], zoom: number): { radius: number; ringRadius: number; ringWidth: number } {
  const z = Math.max(zoom, 1e-3);
  return {
    radius: Math.max(style.radius, style.minScreenRadius / z),
    ringRadius: Math.max(style.ringRadius, style.minScreenRing / z),
    ringWidth: Math.max(style.ringWidth, style.minScreenRingWidth / z),
  };
}

/** `palette` with its bark and branch colours mixed `amount` (0..1) toward `tint`. */
export function tintPalette(palette: TreePalette, tint: number, amount: number): TreePalette {
  if (amount <= 0) return palette;
  const out = { ...palette };
  for (const key of BARK_KEYS) out[key] = lerpColor(palette[key], tint, amount);
  return out;
}

/** The light line along the top of whatever the climber can stand on: the bark's own light tone, mixed `light` (0..1) toward white. */
export function treadColor(palette: TreePalette, light: number): number {
  return lerpColor(palette.trunkHighlight, WHITE, light);
}

export class TreeRenderer {
  readonly view = new Container({ label: 'tree' });

  private readonly canopyLayer = new Graphics({ label: 'canopy' });
  private readonly branchLayer = new Graphics({ label: 'branches' });
  private readonly twigLayer = new Graphics({ label: 'twigs' });
  private readonly rootLayer = new Graphics({ label: 'aerial-roots' });
  /** The trunk's colour and its light, then its shade: the bark picture goes between them, and all of its grain shows. */
  private readonly trunkLayer = new Graphics({ label: 'trunk' });
  private readonly trunkShadeLayer = new Graphics({ label: 'trunk-shade' });
  private readonly hollowLayer = new Graphics({ label: 'hollows' });
  /** Crossbars pass in front of the trunk: the player walks across them over it. */
  private readonly crossbarLayer = new Graphics({ label: 'crossbars' });
  private readonly groundLayer = new Graphics({ label: 'ground' });
  private readonly wireLayer = new Graphics({ label: 'wireframe' });
  private readonly anchorLayer = new Graphics({ label: 'anchors' });
  /** Camera zoom the anchors are sized for, and what they were last drawn from. */
  private zoom = 1;
  private drawn: { tree: TreeData; paletteAt: PaletteAt } | null = null;
  private readonly pictures: TreePictures | null;

  /** Without `pictures` everything is drawn. */
  constructor(
    private readonly style: RenderConfig,
    pictures: TreePictureSource | null = null,
  ) {
    const p = pictures && new TreePictures(pictures);
    this.pictures = p;
    this.trunkShadeLayer.blendMode = 'multiply';
    // Branches sit behind the trunk so their embedded roots are hidden;
    // the swamp sits in front of the trunk base.
    this.view.addChild(
      this.canopyLayer,
      ...(p ? [p.canopy, p.roots] : []),
      this.branchLayer,
      this.twigLayer,
      this.rootLayer,
      this.trunkLayer,
      ...(p ? [p.trunk] : []),
      this.trunkShadeLayer,
      ...(p ? [p.hollows] : []),
      this.hollowLayer,
      this.crossbarLayer,
      this.groundLayer,
      this.wireLayer,
      this.anchorLayer,
    );
  }

  set showAnchors(visible: boolean) {
    this.anchorLayer.visible = visible;
  }

  /** Anchors whose plain dot is left out (special anchors, drawn by SpecialAnchorRenderer). */
  private hidden: ReadonlySet<number> = new Set();

  /** Leave out these anchors' dots; only the anchor layer is redrawn. */
  setHiddenAnchors(ids: ReadonlySet<number>): void {
    this.hidden = ids;
    if (this.drawn) this.drawAnchors(this.drawn.tree, this.drawn.paletteAt);
  }

  /** Size the anchors for the camera zoom; only the anchor layer is redrawn, and only on change. */
  setZoom(zoom: number): void {
    if (!Number.isFinite(zoom) || zoom <= 0 || zoom === this.zoom) return;
    this.zoom = zoom;
    if (this.drawn) this.drawAnchors(this.drawn.tree, this.drawn.paletteAt);
  }

  /**
   * Draw the tree; every part is coloured by the biome palette at its own altitude. An endless
   * chunk above the first is drawn with `{ ground: false }`: the swamp belongs to chunk 0.
   */
  draw(tree: TreeData, paletteAt: PaletteAt, ground: GroundConfig, options: { ground?: boolean } = {}): void {
    this.pictures?.clear();
    for (const child of this.view.children) if (child instanceof Graphics) child.clear();
    const hasGround = options.ground !== false;
    const source = this.pictures?.source;
    if (source?.mode === 'wireframe') {
      drawWireframe(this.wireLayer, tree, source.config, hasGround ? ground : null);
    } else {
      const tint = parseHex(this.style.treeDecor.barkTintColor);
      const bark: PaletteAt = (altitude) => tintPalette(paletteAt(altitude), tint, tree.decor.barkTint);
      this.drawCanopy(tree, paletteAt);
      this.drawBranches(tree.branches, bark);
      this.drawTwigs(tree, bark);
      this.drawRoots(tree, bark);
      this.drawTrunk(tree, bark);
      this.drawHollows(tree, bark);
      if (hasGround) this.drawGround(tree, paletteAt(0), ground);
    }
    this.drawn = { tree, paletteAt };
    this.drawAnchors(tree, paletteAt);
  }

  /** Banyan canopy clumps (far layer first) and fir needle tiers, tinted toward each band's far silhouette. */
  private drawCanopy(tree: TreeData, paletteAt: PaletteAt): void {
    const s = this.style.treeDecor;
    const g = this.canopyLayer;
    const rng = new SeededRandom(tree.seed ^ CANOPY_SEED_SALT);
    const puffs = clamp(Math.round(s.canopyPuffs), 0, MAX_PUFFS);
    const soft = softShapes(s.canopySoftness); // leaves far behind the branches have no sharp edge
    for (const layer of [0, 1] as const) {
      const base = parseHex(layer === 0 ? s.canopyBackColor : s.canopyFrontColor);
      const alpha = layer === 0 ? s.canopyBackAlpha : s.canopyFrontAlpha;
      for (const c of tree.decor.canopy) {
        if (c.layer !== layer) continue;
        const altitude = tree.groundY - c.y;
        const color = lerpColor(base, paletteAt(altitude).farSilhouette, s.canopyBiomeMix);
        const picture = this.pictures?.at(tree.archetype, 'canopy', altitude);
        if (picture) {
          this.pictures!.addClump(picture, c, color, alpha);
          continue;
        }
        // A cloud of puffs round a core, spread over the top so the clump reads as foliage.
        const shapes = [{ x: c.x, y: c.y, rx: c.radius, ry: c.radius * 0.7 }];
        for (let i = 0; i < puffs; i++) {
          const a = Math.PI + (Math.PI * (i + 0.5)) / puffs + rng.range(-0.2, 0.2);
          const r = c.radius * rng.range(0.4, 0.6);
          shapes.push({ x: c.x + Math.cos(a) * c.radius * s.canopyPuffSpread, y: c.y + Math.sin(a) * c.radius * s.canopyPuffSpread * 0.8, rx: r, ry: r });
        }
        for (const { x, y, rx, ry } of shapes) softEllipse(g, soft, x, y, rx, ry);
        g.fill(softFill(soft.disc, color, alpha));
      }
    }
    for (const t of tree.decor.tiers) {
      const altitude = tree.groundY - t.y;
      const color = lerpColor(parseHex(s.needleColor), paletteAt(altitude).farSilhouette, s.needleBiomeMix);
      const picture = this.pictures?.at(tree.archetype, 'canopy', altitude);
      if (picture) {
        this.pictures!.addTier(picture, t, color, s.needleAlpha);
        continue;
      }
      g.poly([t.x - t.halfWidth, t.y, t.x + t.halfWidth, t.y, t.x, t.y - t.height]).fill({ color, alpha: s.needleAlpha });
      // The shaded right half gives the tier a 2.5D cone.
      g.poly([t.x, t.y, t.x + t.halfWidth, t.y, t.x, t.y - t.height]).fill({ color: lerpColor(color, 0, s.needleShade), alpha: s.needleAlpha });
    }
  }

  /** Thin twigs from a branch tip out to a tip anchor placed past it (spiral fir). */
  private drawTwigs(tree: TreeData, paletteAt: PaletteAt): void {
    const g = this.twigLayer;
    // By id, not index: an endless chunk's ids start at its chunk's id range.
    const anchors = new Map(tree.anchors.map((a) => [a.id, a]));
    for (const b of tree.branches) {
      if (b.kind === 'crossbar') continue; // both its ends are tips, and neither reaches past the bar
      const end = b.points[b.points.length - 1];
      const tip = b.anchorIds.map((id) => anchors.get(id)).find((a) => a?.kind === 'tip');
      if (!end || !tip || Math.hypot(tip.x - end.x, tip.y - end.y) < 1) continue;
      g.moveTo(end.x, end.y).lineTo(tip.x, tip.y).stroke({ width: this.style.treeDecor.twigWidth, color: paletteAt(b.altitude).branch, cap: 'round' });
    }
  }

  /** Banyan aerial roots: gently curling strands hanging under the branches. */
  private drawRoots(tree: TreeData, paletteAt: PaletteAt): void {
    const s = this.style.treeDecor;
    const g = this.rootLayer;
    for (const r of tree.decor.roots) {
      const altitude = tree.groundY - r.y;
      const palette = paletteAt(altitude);
      const color = lerpColor(palette.branchShade, palette.farSilhouette, s.rootBiomeMix);
      const picture = this.pictures?.at(tree.archetype, 'aerialRoot', altitude);
      if (picture) {
        this.pictures!.addRoot(picture, r, color, s.rootAlpha);
        continue;
      }
      const curl = r.length * s.rootCurl * (r.branchId % 2 === 0 ? 1 : -1);
      g.moveTo(r.x, r.y)
        .quadraticCurveTo(r.x + curl, r.y + r.length * 0.5, r.x, r.y + r.length)
        .stroke({ width: s.rootWidth, color, alpha: s.rootAlpha, cap: 'round' });
    }
  }

  /** Wind-hollow hollows: a soft halo, a dark recess with a glowing rim, airflow rising out of it. */
  private drawHollows(tree: TreeData, paletteAt: PaletteAt): void {
    const s = this.style.treeDecor;
    const g = this.hollowLayer;
    const glow = parseHex(s.hollowGlowColor);
    const streaks = clamp(Math.round(s.streakCount), 0, MAX_PUFFS);
    for (const h of tree.decor.hollows) {
      const altitude = tree.groundY - h.y;
      const picture = this.pictures?.at(tree.archetype, 'hollow', altitude);
      if (picture) {
        this.pictures!.addHollow(picture, h, paletteAt(altitude).trunk);
      } else {
        g.ellipse(h.x, h.y, h.rx * s.hollowHaloScale, h.ry * s.hollowHaloScale).fill({ color: glow, alpha: s.hollowHaloAlpha });
        g.ellipse(h.x, h.y, h.rx, h.ry).fill({ color: parseHex(s.hollowColor), alpha: s.hollowAlpha });
      }
      g.ellipse(h.x, h.y, h.rx, h.ry).stroke({ width: s.hollowGlowWidth, color: glow, alpha: s.hollowGlowAlpha });
      // Vertical airflow: wavy streaks rising from inside the hollow up the trunk.
      for (let i = 0; i < streaks; i++) {
        const x0 = h.x + (streaks > 1 ? i / (streaks - 1) - 0.5 : 0) * h.rx * 1.2;
        const bottom = h.y + h.ry * 0.6;
        const top = h.y - h.ry * s.streakLength;
        for (let k = 0; k <= STREAK_POINTS; k++) {
          const u = k / STREAK_POINTS;
          const x = x0 + Math.sin(u * TAU + i) * s.streakWave;
          const y = bottom + (top - bottom) * u;
          if (k === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
      }
      if (streaks > 0) g.stroke({ width: s.streakWidth, color: parseHex(s.streakColor), alpha: s.streakAlpha, cap: 'round' });
    }
  }

  destroy(): void {
    this.pictures?.clear();
    this.view.destroy({ children: true });
  }

  private drawTrunk(tree: TreeData, paletteAt: PaletteAt): void {
    const { trunk } = tree;
    if (trunk.length < 2) return;
    const s = this.style.trunk;

    // The trunk is drawn in slices of colorBand px of altitude, each in its own band's
    // colours; neighbouring slices share their edge sample, so there are no gaps.
    const band = Math.max(s.colorBand, MIN_COLOR_BAND);
    const slices: BarkSlice[] = [];
    // Slices of the same colour are shaded as one: inside a biome that is most of them.
    const runs: { start: number; end: number; palette: TreePalette }[] = [];
    let start = 0;
    while (start < trunk.length - 1) {
      let end = start + 1;
      while (end < trunk.length - 1 && trunk[end]!.altitude - trunk[start]!.altitude < band) end++;
      const altitude = (trunk[start]!.altitude + trunk[end]!.altitude) / 2;
      const bark = this.pictures?.barkAt(tree.archetype, altitude) ?? [];
      const covered = bark.reduce((sum, b) => sum + b.weight, 0);
      const palette = paletteAt(altitude);
      this.drawBarkLines(trunk.slice(start, end + 1), palette, 1 - covered);
      slices.push({ start, end, bark });
      const below = runs[runs.length - 1];
      if (below && TRUNK_KEYS.every((key) => below.palette[key] === palette[key])) below.end = end;
      else runs.push({ start, end, palette });
      start = end;
    }
    for (const run of runs) this.drawTrunkRun(trunk.slice(run.start, run.end + 1), run.palette);
    this.pictures?.addBark(tree.archetype, trunk, slices);
  }

  /** A stretch of trunk in one colour, round: narrow bands from light to shade, too close in tone to tell apart. */
  private drawTrunkRun(trunk: TrunkSample[], palette: TreePalette): void {
    this.trunkLayer.poly(trunkBand(trunk, -1, 1)).fill(palette.trunk);
    const paint = (g: Graphics, part: 'light' | 'shade', color: number, target: number) => {
      const bands = cylinderShading(this.style.trunk).map((b: ShadeBand) => ({ from: b.from, to: b.to, value: b[part] }));
      for (const { from, to, value } of mergeBands(bands, TONE_STEP / Math.max(channelGap(palette.trunk, target), 1))) {
        if (value > FAINT) g.poly(trunkBand(trunk, from, to)).fill({ color, alpha: value });
      }
    };
    paint(this.trunkLayer, 'light', palette.trunkHighlight, palette.trunkHighlight);
    paint(this.trunkShadeLayer, 'shade', darkenTo(palette.trunk, palette.trunkShade), palette.trunkShade);
  }

  /** `drawnBark`: how much of the drawn bark lines shows, 0 where a picture has taken their place. */
  private drawBarkLines(trunk: TrunkSample[], palette: TreePalette, drawnBark: number): void {
    const s = this.style.trunk;
    const g = this.trunkShadeLayer;
    const streaks = drawnBark > HIDDEN ? Math.max(0, Math.round(s.barkStreakCount)) : 0;
    for (let i = 0; i < streaks; i++) {
      const u = -1 + (2 * (i + 0.5)) / streaks;
      trunk.forEach((p, k) => {
        const x = p.x + u * p.halfWidth;
        if (k === 0) g.moveTo(x, p.y);
        else g.lineTo(x, p.y);
      });
    }
    if (streaks > 0) g.stroke({ width: s.barkWidth, color: darkenTo(palette.trunk, palette.bark), alpha: s.barkAlpha * drawnBark });
  }

  private drawBranches(branches: Branch[], paletteAt: PaletteAt): void {
    const edges = this.pictures?.source.active ? this.pictures.source.config.foreground : null;

    for (const b of branches) {
      const g = b.kind === 'crossbar' ? this.crossbarLayer : this.branchLayer;
      const palette = paletteAt(b.altitude);
      const { upper, lower } = branchOutline(b);
      const body = [...upper, ...reversePairs(lower)];
      // The round tip; a crossbar's left end is an end too (a limb's base is hidden in the trunk).
      const last = b.points.length - 1;
      const ends = (b.kind === 'crossbar' ? [last, 0] : [last]).filter((i) => b.widths[i]);
      if (edges) {
        // Drawn first and twice as wide: the branch covers the inner half.
        g.poly(body);
        for (const i of ends) g.circle(b.points[i]!.x, b.points[i]!.y, b.widths[i]! / 2);
        g.stroke({ width: edges.outlineWidth * 2, color: lerpColor(palette.branch, BLACK, edges.outlineDark), alpha: edges.outlineAlpha });
      }
      g.poly(body).fill(palette.branch);
      // Round, like the trunk: darker from the top edge to the underside.
      const across = (t: number) => upper.map((v, i) => v + (lower[i]! - v) * t);
      for (let i = 0; i < BRANCH_BANDS; i++) {
        const alpha = this.style.branch.shadeAlpha * smooth((i + 0.5) / BRANCH_BANDS);
        g.poly([...across(i / BRANCH_BANDS), ...reversePairs(across((i + 1) / BRANCH_BANDS))]).fill({ color: palette.branchShade, alpha });
      }
      for (const i of ends) g.circle(b.points[i]!.x, b.points[i]!.y, b.widths[i]! / 2).fill(palette.branch);
      if (edges) {
        g.poly(upper, false).stroke({ width: edges.edgeWidth, color: treadColor(palette, edges.edgeLight), alpha: edges.edgeAlpha, cap: 'round' });
      }
    }
  }

  private drawGround(tree: TreeData, palette: TreePalette, ground: GroundConfig): void {
    const s = this.style.ground;
    const g = this.groundLayer;
    const left = -ground.halfWidth;
    const width = ground.halfWidth * 2;
    const top = tree.groundY;
    const water = 1 - clamp(ground.mudDepthRatio, 0, 1); // the share of the depth above the mud
    const mudTop = top + ground.depth * water;

    // Peat-brown water that thickens into mud: halfway there where the mud begins.
    const surface = lerpColor(palette.swampWater, palette.trunkShade, s.barkMix);
    const band = ground.depth / GROUND_BANDS;
    for (let i = 0; i < GROUND_BANDS; i++) {
      const down = (i + 0.5) / GROUND_BANDS;
      g.rect(left, top + i * band, width, band).fill(lerpColor(surface, palette.mud, smooth(down / Math.max(water * 2, 1e-3))));
    }
    // The bank to stand on, in the branches' colour with moss, melts into the water below it.
    const bank = lerpColor(palette.branch, palette.swampHighlight, s.treadMoss);
    const strip = s.treadDepth / TREAD_BANDS;
    for (let i = 0; strip > 0 && i < TREAD_BANDS; i++) {
      g.rect(left, top + i * strip, width, strip).fill({ color: bank, alpha: s.treadAlpha * (1 - smooth((i + 0.5) / TREAD_BANDS)) });
    }
    // Soft lenses of silt in the bank's colour: without them the swamp is one flat block.
    const silt = new SeededRandom(tree.seed ^ SILT_SEED_SALT);
    const lenses = Array.from({ length: Math.max(0, Math.round(s.siltCount)) }, () => {
      const rx = Math.min((s.siltLength / 2) * silt.range(0.4, 1), ground.halfWidth);
      const ry = (s.siltHeight / 2) * silt.range(0.5, 1);
      // The deeper, the fewer. None reaches up to the tread: that line stays straight.
      const y = top + s.treadDepth + ry * 2 + silt.next() ** 2 * Math.max(ground.depth - s.treadDepth - ry * 4, 0);
      return { x: silt.range(left + rx, left + width - rx), y, rx, ry };
    });
    const soft = softShapes(1);
    for (const { x, y, rx, ry } of lenses) softEllipse(g, soft, x, y, rx, ry);
    if (lenses.length > 0) g.fill(softFill(soft.disc, bank, s.siltAlpha));
    this.drawContact(tree, palette);

    // Ripples only where there is open water, and never overhanging the swamp's ends.
    const rng = new SeededRandom(tree.seed ^ RIPPLE_SEED_SALT);
    const ripples = mudTop > top + s.surfaceWidth ? Math.max(0, Math.round(s.rippleCount)) : 0;
    for (let i = 0; i < ripples; i++) {
      const half = Math.min(rng.range(s.rippleMinLength, s.rippleMaxLength) / 2, ground.halfWidth);
      const x = rng.range(left + half, left + width - half);
      const y = rng.range(top + s.surfaceWidth, mudTop);
      g.moveTo(x - half, y).lineTo(x + half, y);
    }
    if (ripples > 0) g.stroke({ width: s.rippleWidth, color: palette.swampHighlight, alpha: s.rippleAlpha });

    g.moveTo(left, top).lineTo(left + width, top);
    g.stroke({ width: s.surfaceWidth, color: lerpColor(treadColor(palette, s.edgeLight), palette.swampHighlight, s.edgeMoss) });
  }

  /** The trunk's soft shadow on the ground, so that it stands in the swamp instead of on a line. */
  private drawContact(tree: TreeData, palette: TreePalette): void {
    const s = this.style.ground;
    const base = tree.trunk[0];
    if (!base || !(s.contactAlpha > 0)) return;
    const color = lerpColor(palette.trunkShade, BLACK, s.contactDark);
    const reach = base.halfWidth * s.contactSpread;
    // Only its lower half: the ground lies in front of the trunk.
    this.groundLayer
      .rect(base.x - reach, tree.groundY, reach * 2, s.contactDepth)
      .fill({ ...softFill(softShapes(1).disc, color, s.contactAlpha), matrix: LOWER_HALF });
  }

  private drawAnchors(tree: TreeData, paletteAt: PaletteAt): void {
    const s = this.style.anchor;
    const g = this.anchorLayer;
    g.clear();
    const size = anchorSize(s, this.zoom);
    for (const a of tree.anchors) {
      if (this.hidden.has(a.id)) continue;
      const color = paletteAt(tree.groundY - a.y).anchor;
      g.circle(a.x, a.y, size.ringRadius).stroke({ width: size.ringWidth, color, alpha: s.ringAlpha });
      g.circle(a.x, a.y, size.radius).fill({ color, alpha: s.alpha });
    }
  }
}

/** The biggest difference between two colours in any one channel, 0 to 255. */
function channelGap(a: number, b: number): number {
  return Math.max(...[16, 8, 0].map((shift) => Math.abs(((a >> shift) & 0xff) - ((b >> shift) & 0xff))));
}

/** Closed polygon covering the trunk between half-width fractions u0 and u1 (-1 = left edge, 1 = right). */
function trunkBand(trunk: TrunkSample[], u0: number, u1: number): number[] {
  const points: number[] = [];
  for (const p of trunk) points.push(p.x + u0 * p.halfWidth, p.y);
  for (let i = trunk.length - 1; i >= 0; i--) {
    const p = trunk[i]!;
    points.push(p.x + u1 * p.halfWidth, p.y);
  }
  return points;
}

/** Flat [x, y, ...] outlines of a branch: its upper and lower edges, base to tip. */
function branchOutline(b: Branch): { upper: number[]; lower: number[] } {
  const upper: number[] = [];
  const lower: number[] = [];
  const n = b.points.length;
  for (let i = 0; i < n; i++) {
    const p = b.points[i]!;
    const prev = b.points[Math.max(i - 1, 0)]!;
    const next = b.points[Math.min(i + 1, n - 1)]!;
    const len = Math.hypot(next.x - prev.x, next.y - prev.y) || 1;
    const tx = (next.x - prev.x) / len;
    const ty = (next.y - prev.y) / len;
    // Normal that points down the screen (+y), so "lower" is always the underside.
    let nx = -ty;
    let ny = tx;
    if (ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    const half = b.widths[i]! / 2;
    upper.push(p.x - nx * half, p.y - ny * half);
    lower.push(p.x + nx * half, p.y + ny * half);
  }
  return { upper, lower };
}

function reversePairs(flat: number[]): number[] {
  const out: number[] = [];
  for (let i = flat.length - 2; i >= 0; i -= 2) out.push(flat[i]!, flat[i + 1]!);
  return out;
}
