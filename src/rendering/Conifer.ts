/**
 * One tier of a fir's crown as a small texture: drooping boughs set with needles, light at their
 * tips and dark where they leave the trunk, with gaps toward the rim. Drawn once, here; each tier
 * of the tree is then a single rectangle. `needlesOf` and `shapeFor` are the pure part.
 */
import { BufferImageSource, Texture } from 'pixi.js';
import { clamp, lerp } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';
import { smooth } from './Shading';

/** One needle, from its stalk to its tip, in px of the texture. */
export interface Needle {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Half its width at the stalk. */
  half: number;
  /** 0 at the end of a bough, in the light; 1 deep in the crown. */
  hollow: number;
}

/** Px down the texture, and across it for a wide, a middling and a slim tier: stretched, needles would look like grass. */
export const CONIFER_HEIGHT = 416;
export const CONIFER_WIDTHS = [704, 448, 256];
/** Where the tier's own peak, base and sides are, in shares of the texture. The needles hang a little past its base. */
export const CONIFER_BOX = { peak: 0.04, base: 0.86, reach: 0.9 } as const;

const BOUGHS = 5;
/** Px between two stalks of a bough at its rim, between two pairs of needles, and the length of a needle. */
const STALK_GAP = 34;
const NEEDLE_GAP = 7;
const NEEDLE = 19;
const NEEDLE_HALF = 1.7;
/** Stalks start this share of the way out, and bend down more the further they get. */
const STALK_START = 0.15;
const BEND = 1.4;
const SEED = 0xf12;
/** Softness and shade are rounded to steps of one in this many, so that a slider cannot make a texture for every value. */
const STEPS = 10;
/** Needles this near the end of a bough catch the light; those under its stalk's height do not. */
const TIP = 0.42;
const cache = new Map<string, Texture>();

/** The texture whose proportions are nearest to a tier `ratio` times as wide as it is high. */
export function shapeFor(ratio: number): number {
  const off = CONIFER_WIDTHS.map((width) => Math.abs(Math.log(Math.max(ratio, 1e-3) / (width / CONIFER_HEIGHT))));
  return off.indexOf(Math.min(...off));
}

/** Bough `row` (0 the topmost): how far it reaches to both sides, where it leaves the trunk and how far it hangs. */
function bough(shape: number, row: number): { reach: number; top: number; hang: number } {
  const step = ((CONIFER_BOX.base - CONIFER_BOX.peak) * CONIFER_HEIGHT) / BOUGHS;
  return { reach: (CONIFER_WIDTHS[shape]! / 2) * CONIFER_BOX.reach * ((row + 1) / BOUGHS) ** 0.9, top: CONIFER_BOX.peak * CONIFER_HEIGHT + step * row, hang: step * 1.15 };
}

/** The needles of one bough, or of all of them, the lowest first: each bough hangs over the next one down. */
export function needlesOf(shape: number, rows: readonly number[] = Array.from({ length: BOUGHS }, (_, i) => BOUGHS - 1 - i)): Needle[] {
  return rows.flatMap((row) => {
    const rng = new SeededRandom(SEED + shape * 7919 + row * 104729);
    const { reach, top, hang } = bough(shape, row);
    const stalks = Math.max(4, Math.round((reach * 2) / STALK_GAP));
    const needles: Needle[] = [];
    for (let j = 0; j < stalks; j++) {
      const u = clamp(((j + rng.range(0.2, 0.8)) / stalks) * 2 - 1, -1, 1);
      const [from, out] = [CONIFER_WIDTHS[shape]! / 2 + u * reach * STALK_START, u * reach * (1 - STALK_START)];
      const down = hang * rng.range(0.9, 1) * (1 + 0.17 * Math.abs(u) ** 1.5); // the sides droop most
      const count = Math.max(4, Math.round(Math.hypot(out, down) / NEEDLE_GAP));
      for (let k = 1; k <= count; k++) {
        const t = k / count;
        const heading = Math.atan2(down * BEND * t ** (BEND - 1), out);
        for (const side of [-1, 1]) {
          const angle = heading + side * rng.range(0.45, 0.95);
          const length = NEEDLE * (1.1 - 0.45 * t) * rng.range(0.8, 1.1);
          const [x0, y0] = [from + out * t, top + down * t ** BEND];
          needles.push({ x0, y0, x1: x0 + Math.cos(angle) * length, y1: y0 + (Math.sin(angle) * 0.85 + 0.15) * length, half: NEEDLE_HALF, hollow: clamp((1 - t) ** 0.9 + rng.range(-0.1, 0.12), 0, 1) });
        }
      }
    }
    return needles;
  });
}

/** Tier `shape`; `softness` 0 (crisp) to 1 (as if far away), `shade` 0 (all one tone) to 1 (black hollows). Shared: do not destroy. */
export function conifer(shape: number, softness: number, shade: number): Texture {
  const at = clamp(Math.round(shape) || 0, 0, CONIFER_WIDTHS.length - 1);
  const [soft, dark] = [softness, shade].map((v) => clamp(Math.round(v * STEPS) || 0, 0, STEPS)) as [number, number];
  const key = `${at}/${soft}/${dark}`;
  let made = cache.get(key);
  if (!made) cache.set(key, (made = bake(at, soft / STEPS, dark / STEPS)));
  return made;
}

/** Only the needle tips that catch the light, in white: to lay over the same tier in the colour of the sun. Shared: do not destroy. */
export function coniferTips(shape: number, softness: number): Texture {
  const at = clamp(Math.round(shape) || 0, 0, CONIFER_WIDTHS.length - 1);
  const soft = clamp(Math.round(softness * STEPS) || 0, 0, STEPS);
  const key = `${at}/${soft}/tips`;
  let made = cache.get(key);
  if (!made) cache.set(key, (made = bake(at, soft / STEPS, 0, true)));
  return made;
}

/** `tips`: white where a needle's tip catches the light and clear everywhere else, in place of the tier itself. */
function bake(shape: number, softness: number, shade: number, tips = false): Texture {
  const [width, height] = [CONIFER_WIDTHS[shape]!, CONIFER_HEIGHT];
  const cover = new Float32Array(width * height);
  const light = new Float32Array(width * height); // times its cover, which is how both renderers blend
  const blur = 0.9 + softness * 5;
  /** Lay paint over pixel i. Everything here runs for every pixel of every needle: it must not allocate. */
  const dab = (i: number, a: number, hollow: number): void => {
    if (!(a > 0)) return;
    cover[i]! += (1 - cover[i]!) * a;
    light[i] = lerp(light[i]!, tips ? smooth((TIP - hollow) / TIP) : 1 - shade * hollow, a);
  };
  const [first, lastX, lastY] = [(v: number) => Math.max(Math.floor(v), 0), (v: number) => Math.min(v, width - 1), (v: number) => Math.min(v, height - 1)];
  for (let row = BOUGHS - 1; row >= 0; row--) {
    // The dark inside of the bough, open toward its rim, and then its needles.
    const { reach, top, hang } = bough(shape, row);
    for (let y = first(top); y <= lastY(top + hang); y++) {
      const t = (y + 0.5 - top) / hang;
      const wide = reach * (STALK_START + (1 - STALK_START) * t ** (1 / BEND));
      const [across, down, hollow] = [smooth((1 - t) / 0.4), smooth(t / 0.08), 1 - 0.35 * t];
      for (let x = first(width / 2 - reach); x <= lastX(width / 2 + reach); x++) {
        dab(y * width + x, 0.92 * smooth((wide - Math.abs(x + 0.5 - width / 2)) / (reach * 0.5)) * across * down, hollow);
      }
    }
    for (const { x0, y0, x1, y1, half, hollow } of needlesOf(shape, [row])) {
      const [dx, dy, pad] = [x1 - x0, y1 - y0, half + blur];
      const length = Math.hypot(dx, dy) || 1;
      const [left, right] = [first(Math.min(x0, x1) - pad), lastX(Math.max(x0, x1) + pad)];
      const bottom = lastY(Math.max(y0, y1) + pad);
      for (let y = first(Math.min(y0, y1) - pad); y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
          const px = x + 0.5 - x0;
          const py = y + 0.5 - y0;
          const along = (px * dx + py * dy) / length ** 2;
          if (along < 0 || along > 1) continue;
          const aside = Math.abs(px * dy - py * dx) / length;
          dab(y * width + x, smooth((half * (1 - 0.75 * along) - aside) / blur + 0.5), hollow);
        }
      }
    }
  }
  const resource = new Uint8Array(width * height * 4);
  for (let i = 0; i < cover.length; i++) {
    resource[i * 4] = resource[i * 4 + 1] = resource[i * 4 + 2] = Math.round(light[i]! * 255);
    resource[i * 4 + 3] = Math.round((tips ? light[i]! : cover[i]!) * 255);
  }
  return new Texture({ source: new BufferImageSource({ resource, width, height, alphaMode: 'premultiplied-alpha' }) });
}
