/**
 * Makes a PNG smaller without a picture library: down to its slot's size, without colour hidden
 * under full transparency, and, if asked, with at most 256 colours. Pure; optimize-assets.ts is
 * the command line around it.
 */
import type { Raster } from './spriteSheet.ts';

const BPP = 4;

/** Shrink to `width` by `height`, averaging every pixel that falls into one; never enlarges. */
export function shrink(from: Raster, width: number, height: number): Raster {
  if (width >= from.width || height >= from.height) return from;
  const data = new Uint8Array(width * height * BPP);
  const [sx, sy] = [from.width / width, from.height / height];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0, 0];
      let area = 0;
      for (let j = Math.floor(y * sy); j < Math.min((y + 1) * sy, from.height); j++) {
        const h = Math.min(j + 1, (y + 1) * sy) - Math.max(j, y * sy);
        for (let i = Math.floor(x * sx); i < Math.min((x + 1) * sx, from.width); i++) {
          const share = h * (Math.min(i + 1, (x + 1) * sx) - Math.max(i, x * sx));
          const at = (j * from.width + i) * BPP;
          const alpha = from.data[at + 3]! * share;
          for (let c = 0; c < 3; c++) sum[c]! += from.data[at + c]! * alpha; // weighted: clear pixels have no colour
          sum[3]! += alpha;
          area += share;
        }
      }
      const at = (y * width + x) * BPP;
      for (let c = 0; c < 3; c++) data[at + c] = sum[3]! > 0 ? Math.round(sum[c]! / sum[3]!) : 0;
      data[at + 3] = Math.round(sum[3]! / area);
    }
  }
  return { width, height, data };
}

/** Colour under fully clear pixels is never seen but has to be stored: make it black. */
export function clearHidden({ width, height, data }: Raster): Raster {
  const out = data.slice();
  for (let at = 0; at < out.length; at += BPP) if (out[at + 3] === 0) out.fill(0, at, at + 3);
  return { width, height, data: out };
}

/** The same picture with at most `count` colours: the widest group of them is halved until there are enough. */
export function reduceColors({ width, height, data }: Raster, count: number): Raster {
  const seen = new Map<number, number>();
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  for (let at = 0; at < data.length; at += BPP) {
    const key = view.getUint32(at);
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  if (seen.size <= count) return { width, height, data };
  const channel = (color: number, c: number) => (color >>> (24 - c * 8)) & 0xff;
  interface Group {
    colors: number[];
    widest: number;
    span: number;
  }
  const group = (colors: number[]): Group => {
    let [widest, span] = [0, -1];
    for (let c = 0; c < BPP; c++) {
      let [low, high] = [255, 0];
      for (const color of colors) {
        low = Math.min(low, channel(color, c));
        high = Math.max(high, channel(color, c));
      }
      if (high - low > span) [widest, span] = [c, high - low];
    }
    return { colors, widest, span };
  };
  const groups = [group([...seen.keys()])];
  while (groups.length < Math.max(count, 1)) {
    const at = groups.reduce((best, g, i) => (g.colors.length > 1 && g.span > (groups[best]!.colors.length > 1 ? groups[best]!.span : -1) ? i : best), 0);
    const { colors, widest } = groups[at]!;
    if (colors.length < 2) break;
    colors.sort((a, b) => channel(a, widest) - channel(b, widest));
    // Halve by pixels, not by colours: what fills most of the picture gets most of the palette.
    const total = colors.reduce((sum, color) => sum + seen.get(color)!, 0);
    let [cut, passed] = [0, 0];
    while (cut < colors.length - 1 && passed < total / 2) passed += seen.get(colors[cut++]!)!;
    groups.splice(at, 1, group(colors.slice(0, cut)), group(colors.slice(cut)));
  }
  const instead = new Map<number, number[]>();
  for (const { colors } of groups) {
    const total = colors.reduce((sum, color) => sum + seen.get(color)!, 0);
    const mean = [0, 1, 2, 3].map((c) => Math.round(colors.reduce((sum, color) => sum + channel(color, c) * seen.get(color)!, 0) / total));
    for (const color of colors) instead.set(color, mean);
  }
  const out = new Uint8Array(data.length);
  for (let at = 0; at < data.length; at += BPP) out.set(instead.get(view.getUint32(at))!, at);
  return { width, height, data: out };
}

/** Mean difference per channel between two pictures of the same size, 0 to 255, as seen: clear pixels count as equal. */
export function difference(a: Raster, b: Raster): number {
  let sum = 0;
  for (let at = 0; at < a.data.length; at += BPP) {
    const [p, q] = [a.data[at + 3]! / 255, b.data[at + 3]! / 255];
    for (let c = 0; c < 3; c++) sum += Math.abs(a.data[at + c]! * p - b.data[at + c]! * q);
    sum += Math.abs(p - q) * 255;
  }
  return sum / a.data.length;
}
