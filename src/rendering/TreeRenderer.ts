/**
 * Draws a TreeData with PixiJS v8 Graphics: no textures, everything procedural.
 *
 * Geometry is rebuilt only when the tree, palette or style changes (draw()), never per
 * frame; the camera moves the parent container instead.
 */
import { Container, Graphics } from 'pixi.js';
import type { BiomePalette, GroundConfig, RenderConfig } from '../config';
import { clamp } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';
import type { Branch, TreeData, TrunkSample } from '../world/TreeGenerator';

/** Decorrelates ripple placement from the tree's own random stream. */
const RIPPLE_SEED_SALT = 0x5eed;

export class TreeRenderer {
  readonly view = new Container({ label: 'tree' });

  private readonly branchLayer = new Graphics({ label: 'branches' });
  private readonly trunkLayer = new Graphics({ label: 'trunk' });
  private readonly groundLayer = new Graphics({ label: 'ground' });
  private readonly anchorLayer = new Graphics({ label: 'anchors' });

  constructor(private readonly style: RenderConfig) {
    // Branches sit behind the trunk so their embedded roots are hidden;
    // the swamp sits in front of the trunk base.
    this.view.addChild(this.branchLayer, this.trunkLayer, this.groundLayer, this.anchorLayer);
  }

  set showAnchors(visible: boolean) {
    this.anchorLayer.visible = visible;
  }

  draw(tree: TreeData, palette: BiomePalette, ground: GroundConfig): void {
    this.drawBranches(tree.branches, palette);
    this.drawTrunk(tree.trunk, palette);
    this.drawGround(tree, palette, ground);
    this.drawAnchors(tree, palette);
  }

  destroy(): void {
    this.view.destroy({ children: true });
  }

  private drawTrunk(trunk: TrunkSample[], palette: BiomePalette): void {
    const s = this.style.trunk;
    const g = this.trunkLayer;
    g.clear();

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

  private drawBranches(branches: Branch[], palette: BiomePalette): void {
    const g = this.branchLayer;
    g.clear();

    for (const b of branches) {
      const { upper, lower, centre } = branchOutline(b);
      g.poly([...upper, ...reversePairs(lower)]).fill(palette.branch);
      g.poly([...centre, ...reversePairs(lower)]).fill({
        color: palette.branchShade,
        alpha: this.style.branch.shadeAlpha,
      });
      const tip = b.points[b.points.length - 1];
      const tipWidth = b.widths[b.widths.length - 1];
      if (tip && tipWidth) g.circle(tip.x, tip.y, tipWidth / 2).fill(palette.branch);
    }
  }

  private drawGround(tree: TreeData, palette: BiomePalette, ground: GroundConfig): void {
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

  private drawAnchors(tree: TreeData, palette: BiomePalette): void {
    const s = this.style.anchor;
    const g = this.anchorLayer;
    g.clear();
    if (tree.anchors.length === 0) return;

    for (const a of tree.anchors) g.circle(a.x, a.y, s.ringRadius);
    g.stroke({ width: s.ringWidth, color: palette.anchor, alpha: s.ringAlpha });
    for (const a of tree.anchors) g.circle(a.x, a.y, s.radius);
    g.fill({ color: palette.anchor, alpha: s.alpha });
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
