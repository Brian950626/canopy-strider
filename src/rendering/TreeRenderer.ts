/**
 * Draws a TreeData with PixiJS v8 Graphics: no textures, everything procedural.
 *
 * Back to front: canopy (banyan clumps, fir needle tiers), branches, twigs (out to anchors
 * past the tips), aerial roots, trunk, hollows (glow and airflow streaks), swamp, anchors.
 * The canopy sits behind the branches so it never hides a surface to stand on. A tree with
 * `decor.barkTint` has its bark and branch colours mixed toward treeDecor.barkTintColor.
 *
 * Geometry is rebuilt only when the tree, palette or style changes (draw()), never per
 * frame; the camera moves the parent container instead.
 */
import { Container, Graphics } from 'pixi.js';
import type { GroundConfig, RenderConfig } from '../config';
import { lerpColor, parseHex } from '../core/Color';
import { clamp, TAU } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';
import type { BiomePaletteKey } from '../world/BiomeManager';
import type { Branch, TreeData, TrunkSample } from '../world/TreeGenerator';

/** Palette as 0xRRGGBB numbers (BiomeManager.sample(altitude).palette). */
export type TreePalette = Record<BiomePaletteKey, number>;
/** Palette for an altitude, so each part of the tree takes the colours of its own band. */
export type PaletteAt = (altitude: number) => TreePalette;

/** Safety floor for trunk.colorBand, not a tuning parameter. */
const MIN_COLOR_BAND = 10;

/** Decorrelates ripple placement from the tree's own random stream. */
const RIPPLE_SEED_SALT = 0x5eed;
/** Decorrelates canopy puff placement from the tree's own random stream. */
const CANOPY_SEED_SALT = 0xc0f1;
/** Safety cap on puffs per canopy clump and streaks per hollow. */
const MAX_PUFFS = 24;
/** Points along each wavy airflow streak. */
const STREAK_POINTS = 12;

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

export class TreeRenderer {
  readonly view = new Container({ label: 'tree' });

  private readonly canopyLayer = new Graphics({ label: 'canopy' });
  private readonly branchLayer = new Graphics({ label: 'branches' });
  private readonly twigLayer = new Graphics({ label: 'twigs' });
  private readonly rootLayer = new Graphics({ label: 'aerial-roots' });
  private readonly trunkLayer = new Graphics({ label: 'trunk' });
  private readonly hollowLayer = new Graphics({ label: 'hollows' });
  /** Crossbars pass in front of the trunk: the player walks across them over it. */
  private readonly crossbarLayer = new Graphics({ label: 'crossbars' });
  private readonly groundLayer = new Graphics({ label: 'ground' });
  private readonly anchorLayer = new Graphics({ label: 'anchors' });
  /** Camera zoom the anchors are sized for, and what they were last drawn from. */
  private zoom = 1;
  private drawn: { tree: TreeData; paletteAt: PaletteAt } | null = null;

  constructor(private readonly style: RenderConfig) {
    // Branches sit behind the trunk so their embedded roots are hidden;
    // the swamp sits in front of the trunk base.
    this.view.addChild(
      this.canopyLayer,
      this.branchLayer,
      this.twigLayer,
      this.rootLayer,
      this.trunkLayer,
      this.hollowLayer,
      this.crossbarLayer,
      this.groundLayer,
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
    const tint = parseHex(this.style.treeDecor.barkTintColor);
    const bark: PaletteAt = (altitude) => tintPalette(paletteAt(altitude), tint, tree.decor.barkTint);
    this.drawCanopy(tree, paletteAt);
    this.drawBranches(tree.branches, bark);
    this.drawTwigs(tree, bark);
    this.drawRoots(tree, bark);
    this.drawTrunk(tree.trunk, bark);
    this.drawHollows(tree);
    if (options.ground === false) this.groundLayer.clear();
    else this.drawGround(tree, paletteAt(0), ground);
    this.drawn = { tree, paletteAt };
    this.drawAnchors(tree, paletteAt);
  }

  /** Banyan canopy clumps (far layer first) and fir needle tiers, tinted toward each band's far silhouette. */
  private drawCanopy(tree: TreeData, paletteAt: PaletteAt): void {
    const s = this.style.treeDecor;
    const g = this.canopyLayer;
    g.clear();
    const rng = new SeededRandom(tree.seed ^ CANOPY_SEED_SALT);
    const puffs = clamp(Math.round(s.canopyPuffs), 0, MAX_PUFFS);
    for (const layer of [0, 1] as const) {
      const base = parseHex(layer === 0 ? s.canopyBackColor : s.canopyFrontColor);
      const alpha = layer === 0 ? s.canopyBackAlpha : s.canopyFrontAlpha;
      for (const c of tree.decor.canopy) {
        if (c.layer !== layer) continue;
        const color = lerpColor(base, paletteAt(tree.groundY - c.y).farSilhouette, s.canopyBiomeMix);
        // A cloud of puffs round a core, spread over the top so the clump reads as foliage.
        g.ellipse(c.x, c.y, c.radius, c.radius * 0.7);
        for (let i = 0; i < puffs; i++) {
          const a = Math.PI + (Math.PI * (i + 0.5)) / puffs + rng.range(-0.2, 0.2);
          const r = c.radius * rng.range(0.4, 0.6);
          g.circle(c.x + Math.cos(a) * c.radius * s.canopyPuffSpread, c.y + Math.sin(a) * c.radius * s.canopyPuffSpread * 0.8, r);
        }
        g.fill({ color, alpha });
      }
    }
    for (const t of tree.decor.tiers) {
      const color = lerpColor(parseHex(s.needleColor), paletteAt(tree.groundY - t.y).farSilhouette, s.needleBiomeMix);
      g.poly([t.x - t.halfWidth, t.y, t.x + t.halfWidth, t.y, t.x, t.y - t.height]).fill({ color, alpha: s.needleAlpha });
      // The shaded right half gives the tier a 2.5D cone.
      g.poly([t.x, t.y, t.x + t.halfWidth, t.y, t.x, t.y - t.height]).fill({ color: lerpColor(color, 0, s.needleShade), alpha: s.needleAlpha });
    }
  }

  /** Thin twigs from a branch tip out to a tip anchor placed past it (spiral fir). */
  private drawTwigs(tree: TreeData, paletteAt: PaletteAt): void {
    const g = this.twigLayer;
    g.clear();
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
    g.clear();
    for (const r of tree.decor.roots) {
      const curl = r.length * s.rootCurl * (r.branchId % 2 === 0 ? 1 : -1);
      g.moveTo(r.x, r.y)
        .quadraticCurveTo(r.x + curl, r.y + r.length * 0.5, r.x, r.y + r.length)
        .stroke({ width: s.rootWidth, color: paletteAt(tree.groundY - r.y).branchShade, alpha: s.rootAlpha, cap: 'round' });
    }
  }

  /** Wind-hollow hollows: a soft halo, a dark recess with a glowing rim, airflow rising out of it. */
  private drawHollows(tree: TreeData): void {
    const s = this.style.treeDecor;
    const g = this.hollowLayer;
    g.clear();
    const glow = parseHex(s.hollowGlowColor);
    const streaks = clamp(Math.round(s.streakCount), 0, MAX_PUFFS);
    for (const h of tree.decor.hollows) {
      g.ellipse(h.x, h.y, h.rx * s.hollowHaloScale, h.ry * s.hollowHaloScale).fill({ color: glow, alpha: s.hollowHaloAlpha });
      g.ellipse(h.x, h.y, h.rx, h.ry).fill({ color: parseHex(s.hollowColor), alpha: s.hollowAlpha });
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
    this.view.destroy({ children: true });
  }

  private drawTrunk(trunk: TrunkSample[], paletteAt: PaletteAt): void {
    const s = this.style.trunk;
    const g = this.trunkLayer;
    g.clear();
    if (trunk.length < 2) return;

    // The trunk is drawn in slices of colorBand px of altitude, each in its own band's
    // colours; neighbouring slices share their edge sample, so there are no gaps.
    const band = Math.max(s.colorBand, MIN_COLOR_BAND);
    let start = 0;
    while (start < trunk.length - 1) {
      let end = start + 1;
      while (end < trunk.length - 1 && trunk[end]!.altitude - trunk[start]!.altitude < band) end++;
      const slice = trunk.slice(start, end + 1);
      this.drawTrunkSlice(slice, paletteAt((slice[0]!.altitude + slice[slice.length - 1]!.altitude) / 2));
      start = end;
    }
  }

  private drawTrunkSlice(trunk: TrunkSample[], palette: TreePalette): void {
    const s = this.style.trunk;
    const g = this.trunkLayer;
    // Fake cylinder: base colour, a shaded right half, a darker rim and a soft left highlight.
    g.poly(trunkBand(trunk, -1, 1)).fill(palette.trunk);
    g.poly(trunkBand(trunk, s.shadeFrom, 1)).fill({ color: palette.trunkShade, alpha: s.shadeAlpha });
    g.poly(trunkBand(trunk, s.rimFrom, 1)).fill({ color: palette.trunkShade, alpha: s.rimAlpha });
    g.poly(trunkBand(trunk, s.highlightFrom, s.highlightTo)).fill({
      color: palette.trunkHighlight,
      alpha: s.highlightAlpha,
    });

    const streaks = Math.max(0, Math.round(s.barkStreakCount));
    for (let i = 0; i < streaks; i++) {
      const u = -1 + (2 * (i + 0.5)) / streaks;
      trunk.forEach((p, k) => {
        const x = p.x + u * p.halfWidth;
        if (k === 0) g.moveTo(x, p.y);
        else g.lineTo(x, p.y);
      });
    }
    if (streaks > 0) g.stroke({ width: s.barkWidth, color: palette.bark, alpha: s.barkAlpha });
  }

  private drawBranches(branches: Branch[], paletteAt: PaletteAt): void {
    this.branchLayer.clear();
    this.crossbarLayer.clear();

    for (const b of branches) {
      const g = b.kind === 'crossbar' ? this.crossbarLayer : this.branchLayer;
      const palette = paletteAt(b.altitude);
      const { upper, lower, centre } = branchOutline(b);
      g.poly([...upper, ...reversePairs(lower)]).fill(palette.branch);
      g.poly([...centre, ...reversePairs(lower)]).fill({
        color: palette.branchShade,
        alpha: this.style.branch.shadeAlpha,
      });
      const tip = b.points[b.points.length - 1];
      const tipWidth = b.widths[b.widths.length - 1];
      if (tip && tipWidth) g.circle(tip.x, tip.y, tipWidth / 2).fill(palette.branch);
      // A crossbar's left end is an end too (a limb's base is hidden in the trunk).
      const start = b.points[0];
      if (b.kind === 'crossbar' && start) g.circle(start.x, start.y, b.widths[0]! / 2).fill(palette.branch);
    }
  }

  private drawGround(tree: TreeData, palette: TreePalette, ground: GroundConfig): void {
    const s = this.style.ground;
    const g = this.groundLayer;
    g.clear();

    const left = -ground.halfWidth;
    const width = ground.halfWidth * 2;
    const top = tree.groundY;
    const bottom = top + ground.depth;
    const mudTop = top + ground.depth * (1 - clamp(ground.mudDepthRatio, 0, 1));

    g.rect(left, top, width, ground.depth).fill(palette.swampWater);
    g.rect(left, mudTop, width, bottom - mudTop).fill(palette.mud);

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
    g.stroke({ width: s.surfaceWidth, color: palette.swampHighlight });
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

/** Flat [x, y, ...] outlines of a branch: its upper and lower edges and centre line, base to tip. */
function branchOutline(b: Branch): { upper: number[]; lower: number[]; centre: number[] } {
  const upper: number[] = [];
  const lower: number[] = [];
  const centre: number[] = [];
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
    centre.push(p.x, p.y);
  }
  return { upper, lower, centre };
}

function reversePairs(flat: number[]): number[] {
  const out: number[] = [];
  for (let i = flat.length - 2; i >= 0; i -= 2) out.push(flat[i]!, flat[i + 1]!);
  return out;
}
