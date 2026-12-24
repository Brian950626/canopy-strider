import { Texture, type Graphics, type Matrix } from 'pixi.js';

/** Red, green and blue, 0 to 255, not rounded: rounding would hide or invent small steps. */
export type Rgb = [number, number, number];

export const rgb = (color: number): Rgb => [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff];
export const hex = (c: Rgb): number => (Math.round(c[0]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[2]);

/** The biggest difference between two colours in any one channel. */
export const step = (a: Rgb, b: Rgb): number => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));

type Paintable = Pick<Graphics, 'context' | 'blendMode'>;
interface Shape {
  action: string;
  data: unknown[];
}

interface Style {
  color: number;
  alpha: number;
  texture: Texture;
  textureSpace: 'local' | 'global';
  matrix?: Matrix | null;
}

/**
 * What the points at height `y` look like after `g` is painted over `under`: every filled shape
 * that covers the point, in order, with its own opacity, soft texture and the layer's blend mode.
 * Outlines are left out.
 */
export function paintRow(g: Paintable, y: number): (x: number, under: Rgb) => Rgb {
  const row: { shape: Shape; color: Rgb; style: Style }[] = [];
  for (const { action, data } of g.context.instructions) {
    if (action !== 'fill') continue;
    const { style, path } = data as { style: Style; path: { instructions: Shape[] } };
    for (const shape of path.instructions) if (reaches(shape, y)) row.push({ shape, color: rgb(style.color), style });
  }
  const multiply = g.blendMode === 'multiply';
  return (x, under) =>
    row.reduce<Rgb>((out, { shape, color, style }) => {
      if (!covers(shape, x, y)) return out;
      const alpha = style.alpha * textureAlpha(shape, style, x, y);
      return out.map((v, i) => v + ((multiply ? (v * color[i]!) / 255 : color[i]!) - v) * alpha) as Rgb;
    }, under);
}

export const paintAt = (g: Paintable, x: number, y: number, under: Rgb): Rgb => paintRow(g, y)(x, under);

/** How many filled shapes lie over a point: what a graphics card has to paint there. */
export function layersAt(g: Paintable, x: number, y: number): number {
  return g.context.instructions
    .filter((i) => i.action === 'fill')
    .flatMap((i) => (i.data as { path: { instructions: Shape[] } }).path.instructions)
    .filter((shape) => covers(shape, x, y)).length;
}

/** The opacity of a texture stretched over a rectangle, blended between its pixels like on a graphics card. */
function textureAlpha({ action, data }: Shape, { texture, textureSpace, matrix }: Style, x: number, y: number): number {
  if (texture === Texture.WHITE) return 1;
  if (action !== 'rect' || textureSpace !== 'local') throw new Error('only soft textures over a rectangle are known here');
  const [left, top, w, h] = data as number[];
  let at = { x: (x - left!) / w!, y: (y - top!) / h! };
  if (matrix) at = matrix.applyInverse(at);
  const { resource, width, height } = texture.source as unknown as { resource: Uint8Array; width: number; height: number };
  const pixel = (px: number, py: number) => resource[(Math.min(Math.max(py, 0), height - 1) * width + Math.min(Math.max(px, 0), width - 1)) * 4 + 3]! / 255;
  const [fx, fy] = [at.x * width - 0.5, at.y * height - 0.5];
  const [ix, iy] = [Math.floor(fx), Math.floor(fy)];
  const [tx, ty] = [fx - ix, fy - iy];
  const row = (py: number) => pixel(ix, py) * (1 - tx) + pixel(ix + 1, py) * tx;
  return row(iy) * (1 - ty) + row(iy + 1) * ty;
}

/** False only for a polygon that lies wholly above or below `y`: a trunk has hundreds. */
function reaches({ action, data }: Shape, y: number): boolean {
  if (action !== 'poly') return true;
  const points = data[0] as number[];
  let [above, below] = [false, false];
  for (let i = 1; i < points.length; i += 2) {
    if (points[i]! <= y) above = true;
    if (points[i]! >= y) below = true;
  }
  return above && below;
}

function covers({ action, data }: Shape, x: number, y: number): boolean {
  const [a, b, c, d] = data as number[];
  switch (action) {
    case 'rect':
      return x >= a! && x < a! + c! && y >= b! && y < b! + d!;
    case 'circle':
      return Math.hypot(x - a!, y - b!) < c!;
    case 'ellipse':
      return ((x - a!) / c!) ** 2 + ((y - b!) / d!) ** 2 < 1;
    case 'poly':
      return inPolygon(data[0] as number[], x, y);
    default:
      return false;
  }
}

function inPolygon(points: number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 2; i < points.length; j = i, i += 2) {
    const [xi, yi, xj, yj] = [points[i]!, points[i + 1]!, points[j]!, points[j + 1]!];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
