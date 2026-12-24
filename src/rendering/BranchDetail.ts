/**
 * What makes a branch look like wood instead of a flat bar, all drawn over or under the plain
 * body that TreeRenderer paints and never past the surface the climber stands on:
 * - its shape (branchOutline) and the bracket that widens it toward the trunk;
 * - the collar: its wood running on into the trunk, folds of bark round it, a soft shadow below;
 * - grain in segments that follow its curve, moss on its back, a lit rim along its top.
 * Everything is a plain function that adds shapes to a Graphics.
 */
import { Matrix, type Graphics, type Texture } from 'pixi.js';
import type { RenderConfig } from '../config';
import { clamp, lerp, type Vec2 } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';
import type { Branch } from '../world/TreeGenerator';
import { smooth } from './Shading';
import { softFill, softShapes } from './SoftShapes';

export type BranchStyle = RenderConfig['branch'];

/** The trunk where a branch leaves it: its centre and half width at an altitude. */
export type TrunkEdgeAt = (y: number) => { x: number; halfWidth: number };

/** A point along a branch: its centre, its width and the unit normal that points to the underside. */
export interface BranchSpot extends Vec2 {
  width: number;
  nx: number;
  ny: number;
}

/** Shows the left or the right half of a soft bar stretched over a shape: a fade to one side only. */
const FADE_IN = new Matrix(2, 0, 0, 1, 0, 0);
const FADE_OUT = new Matrix(2, 0, 0, 1, -1, 0);
/** Shape detail, not tuning parameters. */
const CURVE_STEPS = 6;
const SHADOW_BANDS = 6;
const MAX_FOLDS = 8;
const FOLD_STEPS = 10;
const FOLD_SEED = 0x0f01d;
const MAX_MOSS = 12;
/** Decorrelates the moss from every other random stream. */
const MOSS_SEED_SALT = 0x3055;
/** Safety floors for sliders. */
const MIN_GRAIN = 0.1;

/** Flat [x, y, ...] outlines of a branch: its upper and lower edges, base to tip. */
export function branchOutline(b: Branch): { upper: number[]; lower: number[] } {
  const upper: number[] = [];
  const lower: number[] = [];
  for (let i = 0; i < b.points.length; i++) {
    const s = spotAt(b, i);
    upper.push(s.x - s.nx * (s.width / 2), s.y - s.ny * (s.width / 2));
    lower.push(s.x + s.nx * (s.width / 2), s.y + s.ny * (s.width / 2));
  }
  return { upper, lower };
}

/** The branch at a point index; between two points at a fraction. */
export function spotAt(b: Branch, at: number): BranchSpot {
  const n = b.points.length;
  const i = Math.min(Math.floor(clamp(at, 0, n - 1)), n - 1);
  const t = clamp(at, 0, n - 1) - i;
  const here = corner(b, i);
  if (t === 0 || i + 1 >= n) return here;
  const next = corner(b, i + 1);
  const nx = lerp(here.nx, next.nx, t);
  const ny = lerp(here.ny, next.ny, t);
  const len = Math.hypot(nx, ny) || 1;
  return { x: lerp(here.x, next.x, t), y: lerp(here.y, next.y, t), width: lerp(here.width, next.width, t), nx: nx / len, ny: ny / len };
}

function corner(b: Branch, i: number): BranchSpot {
  const n = b.points.length;
  const p = b.points[i]!;
  const prev = b.points[Math.max(i - 1, 0)]!;
  const next = b.points[Math.min(i + 1, n - 1)]!;
  const len = Math.hypot(next.x - prev.x, next.y - prev.y) || 1;
  // The normal that points down the screen (+y), so "lower" is always the underside.
  const nx = -(next.y - prev.y) / len;
  const ny = (next.x - prev.x) / len;
  const flip = ny < 0 ? -1 : 1;
  return { x: p.x, y: p.y, width: b.widths[i]!, nx: nx * flip, ny: ny * flip };
}

export function reversePairs(flat: number[]): number[] {
  const out: number[] = [];
  for (let i = flat.length - 2; i >= 0; i -= 2) out.push(flat[i]!, flat[i + 1]!);
  return out;
}

/** Where (as a point index with a fraction) a limb comes out of the trunk; null: it never does. */
export function leavesTrunkAt(b: Branch, trunk: TrunkEdgeAt): number | null {
  const outside = (at: number) => {
    const s = spotAt(b, at);
    const t = trunk(s.y);
    return b.side * (s.x - t.x) - t.halfWidth;
  };
  let last = outside(0);
  if (last >= 0) return 0;
  for (let i = 1; i < b.points.length; i++) {
    const now = outside(i);
    if (now >= 0) return i - 1 + -last / (now - last || 1);
    last = now;
  }
  return null;
}

/** How far along the branch (as a point index) `px` past `from` is. */
function along(b: Branch, from: number, px: number): number {
  let left = px;
  let at = from;
  while (at < b.points.length - 1) {
    const i = Math.floor(at);
    const [p, q] = [b.points[i]!, b.points[i + 1]!];
    const span = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const rest = (i + 1 - at) * span;
    if (rest >= left) return at + left / span;
    left -= rest;
    at = i + 1;
  }
  return b.points.length - 1;
}

/**
 * The bracket under a limb where it meets the trunk, as a closed polygon and its free edge: the
 * limb gets `flare` of its width thicker over `reach` px. Only downward: the top is stood on.
 */
export function bracket(b: Branch, from: number, s: BranchStyle): { shape: number[]; edge: number[] } | null {
  if (!(s.collarFlare > 0) || !(s.collarReach > 0)) return null;
  const inner: number[] = [];
  const edge: number[] = [];
  const start = along(b, from, 0);
  const end = along(b, from, s.collarReach);
  // A little inside the trunk too, whose edge is in front of it.
  for (let k = -1; k <= CURVE_STEPS; k++) {
    const t = Math.max(k, 0) / CURVE_STEPS;
    const p = spotAt(b, k < 0 ? 0 : lerp(start, end, t));
    const drop = p.width * s.collarFlare * (1 - t) ** 2.2;
    const half = p.width / 2;
    inner.push(p.x + p.nx * half * 0.6, p.y + p.ny * half * 0.6);
    edge.push(p.x + p.nx * half, p.y + p.ny * half + drop);
  }
  return { shape: [...inner, ...reversePairs(edge)], edge };
}

/** The wood of a limb running on into the trunk as a soft swelling, not a patch: `wood` its colour, `shade` that of its underside. */
export function drawTongue(g: Graphics, b: Branch, from: number, trunk: TrunkEdgeAt, s: BranchStyle, wood: number, shade: number): void {
  if (!(s.collarTuck > 0) || !(s.collarAlpha > 0)) return;
  const at = spotAt(b, from);
  const half = at.width / 2;
  const drop = at.width * s.collarFlare;
  halfDisc(g, trunk, b.side, at.y - half * 1.3, at.y + half * 1.5 + drop, s.collarTuck, wood, s.collarAlpha);
  halfDisc(g, trunk, b.side, at.y - half * 0.1, at.y + half * 1.7 + drop, s.collarTuck * 0.9, shade, s.collarAlpha * s.shadeAlpha);
}

/** Half a soft disc on the inside of the trunk's edge between two heights, cut along that edge however it leans. */
function halfDisc(g: Graphics, trunk: TrunkEdgeAt, side: number, top: number, bottom: number, depth: number, color: number, alpha: number): void {
  const edge: number[] = [];
  for (let k = 0; k <= CURVE_STEPS; k++) {
    const y = lerp(top, bottom, k / CURVE_STEPS);
    edge.push(edgeAt(trunk, y, side), y);
  }
  const xs = edge.filter((_, i) => i % 2 === 0);
  const inside = side > 0 ? Math.min(...xs) - depth : Math.max(...xs) + depth;
  g.poly([inside, top, ...edge, inside, bottom]).fill({ ...softFill(softShapes(1).disc, color, alpha), matrix: side > 0 ? FADE_IN : FADE_OUT });
}

/** X of the trunk's edge on one side at a height. */
function edgeAt(trunk: TrunkEdgeAt, y: number, side: number): number {
  const t = trunk(y);
  return t.x + side * t.halfWidth;
}

/** Folds of bark curling round the base of a limb: uneven, darkest next to it, each with a light lip. */
export function drawFolds(g: Graphics, b: Branch, from: number, trunk: TrunkEdgeAt, s: BranchStyle, dark: number, light: number): void {
  const count = clamp(Math.round(s.collarFolds), 0, MAX_FOLDS);
  const at = spotAt(b, from);
  const rng = new SeededRandom(FOLD_SEED + b.id * 104729);
  for (let i = 0; i < count; i++) {
    const t = (i + rng.range(0.3, 0.9)) / count;
    const reach = s.collarTuck * lerp(0.35, 1.25, t) * rng.range(0.8, 1.15);
    const up = at.width * lerp(0.5, 1.5, t) * rng.range(0.75, 1.25);
    const down = at.width * lerp(0.6 + s.collarFlare, 2.4 + s.collarFlare, t) * rng.range(0.8, 1.2);
    const lean = rng.range(-0.25, 0.25) * at.width;
    const alpha = s.collarFoldAlpha * (1 - t * 0.7);
    const top: Vec2 = { x: edgeAt(trunk, at.y - up, b.side), y: at.y - up };
    const low: Vec2 = { x: edgeAt(trunk, at.y + down, b.side), y: at.y + down };
    // A tapering sliver, not a line: thin where it leaves the edge, thickest deep in the trunk.
    const curve = (thick: number, shift: number): number[] =>
      Array.from({ length: FOLD_STEPS + 1 }, (_, k) => {
        const u = k / FOLD_STEPS;
        const bow = Math.sin(Math.PI * u) ** 0.8;
        const y = lerp(top.y, low.y, u) + lean * bow;
        return [lerp(top.x, low.x, u) - b.side * (reach * bow + shift + thick * bow), y];
      }).flat();
    const sliver = (thick: number, shift: number) => [...curve(thick, shift), ...reversePairs(curve(0, shift))];
    g.poly(sliver(s.collarFoldWidth, 0)).fill({ color: dark, alpha });
    g.poly(sliver(s.collarFoldWidth * 0.6, s.collarFoldWidth)).fill({ color: light, alpha: alpha * 0.35 });
  }
}

/** The shadow a limb's base throws on the trunk under it; for a layer that multiplies. */
export function drawBaseShadow(g: Graphics, b: Branch, from: number, trunk: TrunkEdgeAt, s: BranchStyle, color: number): void {
  if (!(s.shadowAlpha > 0) || !(s.shadowDepth > 0)) return;
  const at = spotAt(b, from);
  halfDisc(g, trunk, b.side, at.y - at.width * 0.6, at.y + at.width * 0.6 + s.shadowDepth, s.collarTuck + at.width * 0.8, color, s.shadowAlpha);
}

/** The limb itself is darker where it comes out of the trunk, and lights up over `collarReach`; for a layer that multiplies. */
export function drawBaseShade(g: Graphics, b: Branch, from: number, s: BranchStyle, color: number): void {
  const alpha = clamp(s.collarShade * (b.side > 0 ? 1 : s.collarLitSide), 0, 1); // the light comes from the left
  if (!(alpha > 0) || !(s.collarReach > 0)) return;
  const end = along(b, from, s.collarReach * 1.6);
  const top: number[] = [];
  const low: number[] = [];
  for (let k = 0; k <= CURVE_STEPS; k++) {
    const p = spotAt(b, lerp(from, end, k / CURVE_STEPS));
    const drop = p.width * s.collarFlare * (1 - k / CURVE_STEPS);
    top.push(p.x - p.nx * (p.width / 2), p.y - p.ny * (p.width / 2));
    low.push(p.x + p.nx * (p.width / 2), p.y + p.ny * (p.width / 2) + drop);
  }
  g.poly([...top, ...reversePairs(low)]).fill({ ...softFill(softShapes(1).bar, color, alpha), matrix: b.side > 0 ? FADE_OUT : FADE_IN });
}

/** The shadow a crossbar throws on the trunk it passes in front of, following the bar and cut at the trunk's edges. */
export function drawBarShadow(g: Graphics, b: Branch, trunk: TrunkEdgeAt, s: BranchStyle, color: number): void {
  if (!(s.shadowAlpha > 0) || !(s.shadowDepth > 0)) return;
  const under = (x: number): number => {
    for (let i = 1; i < b.points.length; i++) {
      const [p, q] = [b.points[i - 1]!, b.points[i]!];
      if ((x - p.x) * (x - q.x) > 0 || p.x === q.x) continue;
      const t = (x - p.x) / (q.x - p.x);
      return lerp(p.y, q.y, t) + lerp(b.widths[i - 1]!, b.widths[i]!, t) / 2;
    }
    return b.points[0]!.y;
  };
  const middle = b.points[Math.floor(b.points.length / 2)]!;
  /** A line across the trunk `down` px under the bar. */
  const line = (down: number): number[] => {
    const t = trunk(middle.y + down);
    return Array.from({ length: CURVE_STEPS + 1 }, (_, k) => {
      const x = t.x + t.halfWidth * ((2 * k) / CURVE_STEPS - 1);
      return [x, under(x) + down];
    }).flat();
  };
  for (let i = 0; i < SHADOW_BANDS; i++) {
    const alpha = s.shadowAlpha * (1 - smooth((i + 0.5) / SHADOW_BANDS));
    g.poly([...line((i * s.shadowDepth) / SHADOW_BANDS), ...reversePairs(line(((i + 1) * s.shadowDepth) / SHADOW_BANDS))]).fill({ color, alpha });
  }
}

/** Grain along the branch, one straight piece per segment, joined end to end; for a layer that multiplies. */
export function drawGrain(g: Graphics, b: Branch, outline: { upper: number[]; lower: number[] }, texture: Texture, s: BranchStyle): void {
  if (!(s.grainAlpha > 0)) return;
  const scale = Math.max(s.grainScale, MIN_GRAIN);
  const { upper, lower } = outline;
  let run = b.id * 97; // each branch starts somewhere else in the texture
  for (let i = 1; i < b.points.length; i++) {
    const [p, q] = [b.points[i - 1]!, b.points[i]!];
    const span = Math.hypot(q.x - p.x, q.y - p.y);
    if (span === 0) continue;
    const [cos, sin] = [(q.x - p.x) / span, (q.y - p.y) / span];
    // Texture px to world px: turned along the segment, and shifted by what came before it.
    const matrix = new Matrix(cos * scale, sin * scale, -sin * scale, cos * scale, p.x, p.y).translate(-cos * run, -sin * run);
    const k = i * 2;
    g.poly([upper[k - 2]!, upper[k - 1]!, upper[k]!, upper[k + 1]!, lower[k]!, lower[k + 1]!, lower[k - 2]!, lower[k - 1]!])
      .fill({ texture, textureSpace: 'global', matrix, color: 0xffffff, alpha: s.grainAlpha });
    run += span;
  }
}

/** Fibres running up a trunk, one straight piece between two samples; for a layer that multiplies. */
export function drawTrunkGrain(g: Graphics, trunk: readonly { x: number; y: number; halfWidth: number }[], texture: Texture, scale: number, alpha: number): void {
  if (!(alpha > 0)) return;
  const size = Math.max(scale, MIN_GRAIN);
  for (let i = 1; i < trunk.length; i++) {
    const [p, q] = [trunk[i - 1]!, trunk[i]!];
    // The texture's length runs up the trunk and is tied to the world, so it carries on from chunk to chunk.
    const lean = (q.x - p.x) / (q.y - p.y || 1);
    const matrix = new Matrix(lean * size, size, size, 0, p.x - lean * p.y, 0);
    g.poly([p.x - p.halfWidth, p.y, p.x + p.halfWidth, p.y, q.x + q.halfWidth, q.y, q.x - q.halfWidth, q.y])
      .fill({ texture, textureSpace: 'global', matrix, color: 0xffffff, alpha });
  }
}

/** The lit back of a branch: light from its top edge down, fading out before its middle. */
export function drawLight(g: Graphics, outline: { upper: number[]; lower: number[] }, s: BranchStyle, light: number): void {
  if (!(s.lightAlpha > 0) || !(s.lightDepth > 0)) return;
  const { upper, lower } = outline;
  const across = (t: number) => upper.map((v, i) => v + (lower[i]! - v) * t);
  for (let i = 0; i < SHADOW_BANDS; i++) {
    const alpha = s.lightAlpha * (1 - smooth((i + 0.5) / SHADOW_BANDS));
    const [t0, t1] = [(i * s.lightDepth) / SHADOW_BANDS, ((i + 1) * s.lightDepth) / SHADOW_BANDS];
    g.poly([...across(t0), ...reversePairs(across(t1))]).fill({ color: light, alpha });
  }
}

/** How mossy the wood is at an altitude, 0 to 1: thickest in the swamp, nearly gone in the wind up high. */
export function mossAt(altitude: number, s: BranchStyle): number {
  const t = clamp(altitude / Math.max(s.mossTop, 1), 0, 1);
  return clamp(lerp(s.mossLow, s.mossHigh, smooth(t)), 0, 1);
}

/**
 * Cushions of moss on a branch's back, with a few strands hanging from its underside. They start
 * `inset` px under the top edge, so the line that shows where to stand stays clear of them.
 */
export function drawMoss(g: Graphics, b: Branch, seed: number, s: BranchStyle, colors: { moss: number; light: number }, inset: number, from: number): void {
  const amount = mossAt(b.altitude, s);
  const rng = new SeededRandom((seed ^ MOSS_SEED_SALT) + b.id * 7919);
  const count = Math.min(Math.round((b.length / Math.max(s.mossSpacing, 1)) * amount), MAX_MOSS);
  const last = b.points.length - 1;
  for (let i = 0; i < count; i++) {
    // Every number is drawn even where a cushion falls away, so a slider never reshuffles the rest.
    const middle = lerp(from, last, (i + rng.range(0.1, 0.9)) / count);
    const length = s.mossLength * rng.range(0.4, 1.2);
    const depth = rng.range(0.55, 1);
    const lumps = 5 + Math.floor(rng.range(0, 4));
    const rolls = Array.from({ length: lumps + 1 }, () => rng.range(0.45, 1));
    const strand = rng.range(0, 1);
    const start = Math.max(middle - length / 2 / (b.length / last), from);
    const end = Math.min(middle + length / 2 / (b.length / last), last);
    if (end - start < 0.05) continue;
    const top: number[] = [];
    const low: number[] = [];
    const lip: number[] = [];
    for (let k = 0; k <= lumps; k++) {
      const t = k / lumps;
      const p = spotAt(b, lerp(start, end, t));
      const y0 = -p.width / 2 + inset;
      const deep = p.width * s.mossDepth * depth * Math.sin(Math.PI * t) ** 0.6 * rolls[k]!;
      top.push(p.x + p.nx * y0, p.y + p.ny * y0);
      low.push(p.x + p.nx * (y0 + deep), p.y + p.ny * (y0 + deep));
      lip.push(p.x + p.nx * (y0 + deep * 0.45), p.y + p.ny * (y0 + deep * 0.45));
    }
    g.poly([...top, ...reversePairs(low)]).fill({ color: colors.moss, alpha: s.mossAlpha });
    g.poly([...top, ...reversePairs(lip)]).fill({ color: colors.light, alpha: s.mossAlpha * 0.55 });
    if (strand < amount * 0.7) {
      const p = spotAt(b, middle);
      const [x, y] = [p.x + p.nx * (p.width / 2 - 1), p.y + p.ny * (p.width / 2 - 1)];
      for (const [dx, reach] of [[-5, 0.6], [0, 1], [6, 0.45]] as const) {
        const hang = s.mossStrand * reach * depth;
        g.moveTo(x + dx, y).quadraticCurveTo(x + dx + 2, y + hang * 0.6, x + dx - 1, y + hang).stroke({ width: 1.5, color: colors.moss, alpha: s.mossAlpha * 0.8, cap: 'round' });
      }
    }
  }
}
