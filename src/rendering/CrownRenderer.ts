/**
 * Draws a crown (CrownShape) on two layers of a tree, one behind the branches and one before the
 * trunk, and its shadow on a third that darkens the trunk. A clump is one rectangle whose texture brings its own leaves, light and shade, tinted by
 * how much sun it gets; over those in the sun lies a second one with only the lit edges.
 */
import { Matrix, type Graphics, type Texture } from 'pixi.js';
import type { ArchetypeId, RenderConfig } from '../config';
import { lerpColor, parseHex } from '../core/Color';
import { clamp } from '../core/MathUtils';
import { trunkAt, type TreeData } from '../world/TreeGenerator';
import { conifer, CONIFER_BOX, coniferTips, shapeFor } from './Conifer';
import { crownStyle, FRINGE_GROW, rimOf, type Bough, type Clump, type Crown } from './CrownShape';
import { leafClump, type LeafShape } from './LeafClumps';
import { smooth } from './Shading';
import { MIRROR, softFill } from './SoftShapes';
import type { PaletteAt } from './TreeRenderer';

export interface CrownLayers {
  /** Behind the branches, and before the trunk. */
  back: Graphics;
  front: Graphics;
  /** Over the trunk, and multiplied with it: the grain of its bark stays. */
  shade: Graphics;
}

/** What a clump is drawn with, and the rectangle to stretch it over. */
interface Leaves {
  body: Texture;
  rim: Texture;
  box: [x: number, y: number, width: number, height: number];
}

const SHAPES: Record<ArchetypeId, LeafShape | 'tier'> = { banyan: 'broad', spiralFir: 'tier', windHollow: 'swept' };
/** The leaves end this share of the way to the edge of their texture. */
const CLUMP_REACH = 0.94;
/** Crisp needles with dark hollows: the crown is near, unlike the tiers further down behind the branches. */
const NEEDLES = { softness: 0.1, shade: 0.7 } as const;
/** How much darker than the leaves the bigger copy behind them is (FRINGE_GROW), 0 to 1. */
const FRINGE_DARK = 0.72;
/** A bough is drawn as this many strips inside each other, lighter and further toward the light one by one: enough to look round. */
const BOUGH_STRIPS = 7;
const BOUGH_LIGHT = 0.16;
/** The trunk's shadow under the crown: px it reaches down from the lowest leaves before it, px it reaches up behind them, and how many steps it fades in. */
const EAVES = { down: 230, up: 80, bands: 30 } as const;
/** What the wood under the crown is multiplied with: nearly black, a little cold. */
const EAVES_TONE = 0x2a2830;
/** A rim fainter than this does not show. */
const FAINT = 1 / 255;
const BLACK = 0x000000;

export function drawCrown(on: CrownLayers, crown: Crown, tree: Pick<TreeData, 'archetype' | 'groundY'>, render: RenderConfig, paletteAt: PaletteAt, barkAt: PaletteAt): void {
  const { back, front } = on;
  const s = render.crown;
  const style = crownStyle(render, tree.archetype);
  const [shade, body, lit, rim] = [style.shadeColor, style.bodyColor, style.litColor, style.rimColor].map(parseHex) as [number, number, number, number];
  const shape = SHAPES[tree.archetype];
  if (s.eavesAlpha > 0) drawEaves(on.shade, crown, tree.groundY, clamp(s.eavesAlpha, 0, 1));
  const drawBoughs = () => {
    for (const b of crown.boughs) drawBough(back, b, tree.groundY, s.boughShade, barkAt);
  };
  // The dark mass first, the boughs over it, and the leaves they carry over both.
  const first = crown.clumps.findIndex((c) => c.tone !== 'shade');
  if (first < 0) drawBoughs();
  crown.clumps.forEach((c, i) => {
    if (i === first) drawBoughs();
    const g = c.before ? front : back;
    const tone = c.light < 0.5 ? lerpColor(shade, body, c.light * 2) : lerpColor(body, lit, c.light * 2 - 1);
    const color = lerpColor(tone, paletteAt(tree.groundY - c.y).farSilhouette, s.biomeMix);
    const { body: leaves, rim: edges, box } = leavesOf(shape, c);
    const [matrix, other] = c.mirrored ? [MIRROR, Matrix.IDENTITY] : [Matrix.IDENTITY, MIRROR];
    if (c.tone !== 'shade' && shape !== 'tier') {
      const [x, y, w, h] = box;
      const [wide, high] = [w * FRINGE_GROW, h * FRINGE_GROW];
      // Leaves that stream in the wind all point the same way, the ones behind too.
      g.rect(x - (wide - w) / 2, y - (high - h) / 2, wide, high).fill({ ...softFill(leaves, lerpColor(color, shade, FRINGE_DARK), 1), matrix: shape === 'swept' ? matrix : other });
    }
    g.rect(...box).fill({ ...softFill(leaves, color, 1), matrix });
    const alpha = clamp(s.rimAlpha * rimOf(c.light, s.rimFrom), 0, 1);
    if (alpha > FAINT) g.rect(...box).fill({ ...softFill(edges, rim, alpha), matrix });
  });
}

function leavesOf(shape: LeafShape | 'tier', c: Clump): Leaves {
  if (shape !== 'tier') {
    const [w, h] = [(c.rx * 2) / CLUMP_REACH, (c.ry * 2) / CLUMP_REACH];
    return { ...leafClump(shape, c.kind), box: [c.x - w / 2, c.y - h / 2, w, h] };
  }
  // From its peak to its base, and as wide as its boughs reach.
  const [w, h] = [(c.rx * 2) / CONIFER_BOX.reach, (c.ry * 2) / (CONIFER_BOX.base - CONIFER_BOX.peak)];
  const kind = shapeFor(w / h);
  return { body: conifer(kind, NEEDLES.softness, NEEDLES.shade), rim: coniferTips(kind, NEEDLES.softness), box: [c.x - w / 2, c.y - c.ry - CONIFER_BOX.peak * h, w, h] };
}

/** In the wood's own colours, but in the shade of the leaves: no light edge, for nobody can stand on it. */
function drawBough(g: Graphics, b: Bough, groundY: number, shade: number, barkAt: PaletteAt): void {
  const palette = barkAt(groundY - b.points[0]!.y);
  const dark = lerpColor(palette.trunkShade, BLACK, shade);
  for (let i = 0; i < BOUGH_STRIPS; i++) {
    const t = i / (BOUGH_STRIPS - 1);
    g.poly(ribbon(b, 1 - 0.86 * t, BOUGH_LIGHT * t)).fill(lerpColor(dark, palette.trunk, smooth(t) * (1 - shade)));
  }
}

/**
 * The trunk goes up into the shade of its own crown: darker the nearer it gets to the lowest leaves
 * before it. In thin flat bands: Graphics repeats a texture at its edges, which would show as a line.
 */
function drawEaves(g: Graphics, crown: Crown, groundY: number, alpha: number): void {
  const at = (y: number) => trunkAt(crown, groundY - y);
  const over = crown.clumps.filter((c) => c.before && Math.abs(c.x - at(c.y).x) < at(c.y).halfWidth + c.rx * 0.5);
  if (over.length === 0) return;
  const leaves = Math.max(...over.map((c) => c.y + c.ry * 0.9));
  const band = (from: number, to: number, share: number) => {
    const [top, bottom] = [Math.max(from, crown.apex.y), Math.min(to, groundY)];
    if (top >= bottom) return;
    const [a, b] = [at(top), at(bottom)];
    g.poly([a.x - a.halfWidth, top, a.x + a.halfWidth, top, b.x + b.halfWidth, bottom, b.x - b.halfWidth, bottom]).fill({ color: EAVES_TONE, alpha: alpha * share });
  };
  for (let i = 0; i < 4; i++) band(leaves - (EAVES.up * (i + 1)) / 4, leaves - (EAVES.up * i) / 4, 1);
  for (let i = 0; i < EAVES.bands; i++) band(leaves + (EAVES.down * i) / EAVES.bands, leaves + (EAVES.down * (i + 1)) / EAVES.bands, 1 - smooth((i + 0.5) / EAVES.bands));
}

/** Closed outline of a bough, `share` as wide as it is and moved up toward the light by `lift` of its width. */
function ribbon({ points, widths }: Bough, share: number, lift: number): number[] {
  const [left, right]: [number[], number[]] = [[], []];
  points.forEach((p, i) => {
    const [a, b] = [points[Math.max(i - 1, 0)]!, points[Math.min(i + 1, points.length - 1)]!];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const half = (widths[i]! * share) / 2;
    const [nx, ny] = [(-(b.y - a.y) / length) * half, ((b.x - a.x) / length) * half];
    const y = p.y - widths[i]! * lift;
    left.push(p.x + nx, y + ny);
    right.unshift(p.x - nx, y - ny);
  });
  return [...left, ...right];
}
