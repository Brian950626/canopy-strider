/**
 * A clump of foliage as one small texture: sprigs with pointed leaves, thinning out toward the
 * rim. Drawn once, here; each clump of the tree and of the background is then a single rectangle,
 * however many leaves it shows. `sprigsOf` and `leafCover` are the pure part.
 */
import { BufferImageSource, Texture } from 'pixi.js';
import { clamp, TAU } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';
import { smooth } from './Shading';

/** One leaf: where its stalk ends, which way it points and how long it is. The clump spans -1 to 1. */
export interface Leaf {
  x: number;
  y: number;
  angle: number;
  length: number;
}

/** Px across the texture. */
export const FOLIAGE_SIZE = 192;
/** Different clumps to choose from, so that neighbours do not look alike. */
export const FOLIAGE_KINDS = 4;
const SPRIGS = 34;
const SPRIG_LEAVES = 5;
const LEAF_LENGTH = 0.085;
/** Widest half of a leaf, in leaf lengths. */
const LEAF_WIDTH = 0.22;
const SEED = 0x1eaf;
/** Softness is rounded to steps of one in this many, so that a slider cannot make a texture for every value. */
const STEPS = 10;
const cache = new Map<string, Texture>();

/** The leaves of clump `kind`; all of them lie inside the texture. */
export function sprigsOf(kind: number): Leaf[] {
  const rng = new SeededRandom(SEED + kind * 7919);
  const leaves: Leaf[] = [];
  for (let i = 0; i < SPRIGS; i++) {
    const a = ((i + rng.range(0, 1)) / SPRIGS) * TAU * 3; // three turns: rim, middle and heart
    const r = 0.8 * Math.sqrt(rng.range(0.02, 1));
    const heading = a + rng.range(-0.7, 0.7);
    const length = LEAF_LENGTH * rng.range(0.75, 1.25);
    for (let k = 0; k < SPRIG_LEAVES; k++) {
      // One leaf at the tip, the others in pairs along the stalk.
      const tip = k === SPRIG_LEAVES - 1;
      const at = length * (tip ? 1.5 : 0.35 + 0.55 * Math.floor(k / 2)) - length;
      leaves.push({
        x: Math.cos(a) * r + Math.cos(heading) * at,
        y: Math.sin(a) * r + Math.sin(heading) * at,
        angle: heading + (tip ? 0 : k % 2 === 0 ? 0.75 : -0.75),
        length,
      });
    }
  }
  return leaves;
}

/** How much of the point (x, y) a leaf covers, 0 to 1, with an edge `blur` wide. */
export function leafCover({ x: lx, y: ly, angle, length }: Leaf, x: number, y: number, blur: number): number {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const along = ((x - lx) * cos + (y - ly) * sin) / length;
  if (along <= 0 || along >= 1) return 0;
  const aside = Math.abs((y - ly) * cos - (x - lx) * sin);
  // Widest a third of the way out, pointed at the tip.
  const half = length * LEAF_WIDTH * Math.sin(Math.PI * along ** 0.7);
  return smooth((half - aside) / Math.max(blur, 1e-3) + 0.5);
}

/** Clump `kind` in white; `softness` 0 (crisp) to 1 (as if far away). Shared: do not destroy. */
export function foliage(kind: number, softness: number): Texture {
  const k = ((Math.round(kind) % FOLIAGE_KINDS) + FOLIAGE_KINDS) % FOLIAGE_KINDS;
  const step = clamp(Math.round(softness * STEPS) || 0, 0, STEPS);
  const key = `${k}/${step}`;
  let made = cache.get(key);
  if (!made) cache.set(key, (made = bake(k, step / STEPS)));
  return made;
}

function bake(kind: number, softness: number): Texture {
  const cover = new Float32Array(FOLIAGE_SIZE * FOLIAGE_SIZE);
  const blur = 0.012 + softness * 0.05;
  const px = (v: number) => clamp(Math.round(((v + 1) / 2) * FOLIAGE_SIZE), 0, FOLIAGE_SIZE - 1);
  for (const leaf of sprigsOf(kind)) {
    // Only the pixels round the leaf: the whole texture for each would take seconds.
    const reach = leaf.length + blur;
    for (let j = px(leaf.y - reach); j <= px(leaf.y + reach); j++) {
      for (let i = px(leaf.x - reach); i <= px(leaf.x + reach); i++) {
        const at = j * FOLIAGE_SIZE + i;
        const value = leafCover(leaf, ((i + 0.5) / FOLIAGE_SIZE) * 2 - 1, ((j + 0.5) / FOLIAGE_SIZE) * 2 - 1, blur);
        cover[at] = Math.max(cover[at]!, value);
      }
    }
  }
  const resource = new Uint8Array(cover.length * 4);
  // White times its opacity in every channel, which is how both renderers blend.
  cover.forEach((value, i) => resource.fill(Math.round(value * 255), i * 4, i * 4 + 4));
  return new Texture({ source: new BufferImageSource({ resource, width: FOLIAGE_SIZE, height: FOLIAGE_SIZE, alphaMode: 'premultiplied-alpha' }) });
}
