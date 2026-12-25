/**
 * Dense clumps of leaves for the crown at the summit, each as two small textures: the `body`,
 * bright where a leaf lies in the open and dark between the leaves and on the underside, and the
 * `rim`, only the edges of the upper leaves that the sun catches. Both are grey or white and take
 * their colour from the tint, so that one drawing fits every crown. Drawn once, here; a clump of
 * the crown is then two rectangles. Unlike Foliage, whose clumps are airy and all one tone, these
 * are solid and carry their own light.
 *
 * `clumpLeaves` and `clumpPixels` are the pure part.
 */
import { BufferImageSource, Texture } from 'pixi.js';
import { clamp, lerp, TAU } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';
import { smooth } from './Shading';

/** broad: round leaves in rosettes, all round the clump; swept: slender ones that stream to the right. */
export type LeafShape = 'broad' | 'swept';

/** Where a leaf leaves its stalk, in half heights of the texture from its middle; y down. */
export interface ClumpLeaf {
  x: number;
  y: number;
  angle: number;
  length: number;
  /** How much light it gets, 0 to 1. */
  light: number;
}

export interface ClumpTextures {
  body: Texture;
  rim: Texture;
}

/** Px of a clump's textures. */
export const CLUMP_SIZE: Readonly<Record<LeafShape, { width: number; height: number }>> = {
  broad: { width: 288, height: 288 },
  swept: { width: 416, height: 192 },
};
/** Different clumps to choose from, so that neighbours do not look alike. */
export const CLUMP_KINDS = 3;

const SPRIGS: Readonly<Record<LeafShape, number>> = { broad: 62, swept: 74 };
const SPRIG_LEAVES: Readonly<Record<LeafShape, number>> = { broad: 5, swept: 4 };
const LEAF_LENGTH: Readonly<Record<LeafShape, number>> = { broad: 0.17, swept: 0.36 };
/** Widest half of a leaf, in leaf lengths. */
const LEAF_WIDTH: Readonly<Record<LeafShape, number>> = { broad: 0.27, swept: 0.1 };
/** The solid heart of the clump: its size in half heights, how it fades, and how dark it is below and above. */
const CORE = { size: 0.7, fade: 0.16, dark: 0.24, light: 0.44 } as const;
/** Brightness of a leaf in the shade and in the light. */
const LEAF_TONE = { dark: 0.36, light: 1 } as const;
/** Leaves with more light than this have a lit edge. */
const RIM_FROM = 0.6;
/** Golden angle: sprigs spread evenly, in no pattern that shows. */
const GOLDEN = 2.39996;
const SEED = 0xc1a5;
const cache = new Map<string, ClumpTextures>();

const seedOf = (shape: LeafShape, kind: number): number => SEED + kind * 7919 + (shape === 'swept' ? 104729 : 0);

/** The leaves of a clump, those in the light last: they lie over the others. */
export function clumpLeaves(shape: LeafShape, kind: number): ClumpLeaf[] {
  const rng = new SeededRandom(seedOf(shape, kind));
  const aspect = CLUMP_SIZE[shape].width / CLUMP_SIZE[shape].height;
  const size = LEAF_LENGTH[shape];
  const leaves: ClumpLeaf[] = [];
  for (let i = 0; i < SPRIGS[shape]; i++) {
    const a = i * GOLDEN + rng.range(-0.25, 0.25);
    const r = Math.sqrt((i + 0.5) / SPRIGS[shape]);
    const [x, y] = shape === 'broad' ? [Math.cos(a) * r * 0.76, Math.sin(a) * r * 0.74] : [Math.cos(a) * r * (aspect - 0.62) - 0.08, Math.sin(a) * r * 0.7];
    // Round the clump they point outward and hang a little; in the wind all of them the same way.
    const heading = shape === 'broad' ? Math.atan2(Math.sin(a) + 0.15, Math.cos(a)) + rng.range(-0.5, 0.5) : rng.range(-0.3, 0.36);
    const spread = shape === 'broad' ? 0.62 : 0.24;
    const count = SPRIG_LEAVES[shape];
    for (let k = 0; k < count; k++) {
      const angle = heading + (k - (count - 1) / 2) * spread + rng.range(-0.12, 0.12);
      const length = size * rng.range(0.78, 1.18) * (1 - 0.1 * Math.abs(k - (count - 1) / 2));
      const [midX, midY] = [x + (Math.cos(angle) * length) / 2, y + (Math.sin(angle) * length) / 2];
      const light = clamp(0.48 - midY * 0.62 - (midX / aspect) * 0.12 + rng.range(-0.15, 0.15), 0, 1);
      leaves.push({ x, y, angle, length, light });
    }
  }
  return leaves.sort((p, q) => p.light - q.light);
}

/** RGBA pixels of a clump's body and rim, white or grey times their opacity. */
export function clumpPixels(shape: LeafShape, kind: number): { body: Uint8Array; rim: Uint8Array } {
  const { width, height } = CLUMP_SIZE[shape];
  const half = height / 2;
  const aspect = width / height;
  const cover = new Float32Array(width * height);
  const tone = new Float32Array(width * height); // times its cover, which is how both renderers blend
  const edge = new Float32Array(width * height);
  const wobble = new SeededRandom(seedOf(shape, kind) ^ 0x3b);
  const waves = [3, 5, 8].map((n) => ({ n, at: wobble.range(0, TAU), size: 0.22 / n }));

  // The dark heart: without it the sky would show between the leaves.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [u, v] = [(x + 0.5) / half / aspect - 1, (y + 0.5) / half - 1];
      const r = Math.hypot(u, v);
      if (r > 1) continue;
      const round = Math.atan2(v, u);
      let size = CORE.size;
      for (const { n, at, size: deep } of waves) size += CORE.size * deep * Math.sin(round * n + at);
      const a = 0.98 * smooth((size - r) / CORE.fade);
      cover[y * width + x] = a;
      tone[y * width + x] = a * lerp(CORE.light, CORE.dark, smooth((v + 0.8) / 1.6));
    }
  }

  const blur = 1.3 / half;
  for (const leaf of clumpLeaves(shape, kind)) {
    const [cos, sin] = [Math.cos(leaf.angle), Math.sin(leaf.angle)];
    // Only the pixels round the leaf, from its stalk to its tip.
    const px = (v: number, size: number, middle: number) => clamp(Math.round((v + middle) * half), 0, size - 1);
    const [tipX, tipY] = [leaf.x + cos * leaf.length, leaf.y + sin * leaf.length];
    const pad = leaf.length * LEAF_WIDTH[shape] + blur * 2;
    const bright = lerp(LEAF_TONE.dark, LEAF_TONE.light, leaf.light);
    const sun = smooth((leaf.light - RIM_FROM) / (1 - RIM_FROM));
    const [top, bottom] = [px(Math.min(leaf.y, tipY) - pad, height, 1), px(Math.max(leaf.y, tipY) + pad, height, 1)];
    const [left, right] = [px(Math.min(leaf.x, tipX) - pad, width, aspect), px(Math.max(leaf.x, tipX) + pad, width, aspect)];
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const [dx, dy] = [(x + 0.5) / half - aspect - leaf.x, (y + 0.5) / half - 1 - leaf.y];
        const along = (dx * cos + dy * sin) / leaf.length;
        if (along <= 0 || along >= 1) continue;
        const aside = dy * cos - dx * sin;
        const wide = leaf.length * LEAF_WIDTH[shape] * Math.sin(Math.PI * along ** 0.75);
        const a = smooth((wide - Math.abs(aside)) / blur + 0.5);
        if (!(a > 0)) continue;
        const i = y * width + x;
        // Lighter toward the tip and on its upper half, with a dark vein down the middle.
        const up = clamp((-aside * cos) / Math.max(wide, 1e-6), -1, 1);
        const vein = 1 - 0.2 * Math.exp(-((aside / (wide * 0.2 + 1e-6)) ** 2));
        const value = clamp(bright * (0.84 + 0.16 * along) * (1 + 0.1 * up) * vein, 0, 1);
        cover[i]! += (1 - cover[i]!) * a;
        tone[i] = lerp(tone[i]!, value, a);
        edge[i] = lerp(edge[i]!, sun * smooth((up - 0.1) / 0.7) * (0.45 + 0.55 * along), a);
      }
    }
  }

  const body = new Uint8Array(width * height * 4);
  const rim = new Uint8Array(width * height * 4);
  for (let i = 0; i < cover.length; i++) {
    const a = Math.round(cover[i]! * 255);
    body.fill(Math.min(Math.round(tone[i]! * 255), a), i * 4, i * 4 + 3);
    body[i * 4 + 3] = a;
    rim.fill(Math.round(edge[i]! * 255), i * 4, i * 4 + 4);
  }
  return { body, rim };
}

/** Clump `kind` (any whole number). Shared: do not destroy. */
export function leafClump(shape: LeafShape, kind: number): ClumpTextures {
  const k = ((Math.round(kind) % CLUMP_KINDS) + CLUMP_KINDS) % CLUMP_KINDS;
  const key = `${shape}/${k}`;
  let made = cache.get(key);
  if (!made) {
    const pixels = clumpPixels(shape, k);
    cache.set(key, (made = { body: textureOf(shape, pixels.body), rim: textureOf(shape, pixels.rim) }));
  }
  return made;
}

function textureOf(shape: LeafShape, resource: Uint8Array): Texture {
  return new Texture({ source: new BufferImageSource({ resource, ...CLUMP_SIZE[shape], alphaMode: 'premultiplied-alpha' }) });
}
