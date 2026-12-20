/**
 * Seeded 2D gradient (Perlin) noise in [-1, 1].
 *
 * Ken Perlin's improved noise: a permutation table shuffled by the project's seeded
 * random, quintic fade curves, and eight gradients (diagonals and axes). With these
 * gradients the result is bounded by 1, is exactly 0 on the integer lattice and is
 * smooth everywhere, which is what gusts, thermal pulses and screen shake need.
 */
import { SeededRandom } from './SeededRandom';

const SIZE = 256;
const MASK = SIZE - 1;
/** Gradient x, y for the low 3 bits of a hash. */
const GRAD_X = [1, -1, 1, -1, 1, -1, 0, 0];
const GRAD_Y = [1, 1, -1, -1, 0, 0, 1, -1];

export class PerlinNoise {
  /** Permutation table, doubled so index + 1 never wraps. */
  private readonly perm = new Uint8Array(SIZE * 2);

  constructor(seed: number) {
    const rng = new SeededRandom(seed);
    const p = new Uint8Array(SIZE);
    for (let i = 0; i < SIZE; i++) p[i] = i;
    for (let i = SIZE - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      const t = p[i]!;
      p[i] = p[j]!;
      p[j] = t;
    }
    for (let i = 0; i < SIZE * 2; i++) this.perm[i] = p[i & MASK]!;
  }

  noise2(x: number, y: number): number {
    const fx = Math.floor(x);
    const fy = Math.floor(y);
    const xi = fx & MASK;
    const yi = fy & MASK;
    const xf = x - fx;
    const yf = y - fy;
    const u = fade(xf);
    const v = fade(yf);

    const perm = this.perm;
    const aa = perm[perm[xi]! + yi]!;
    const ab = perm[perm[xi]! + yi + 1]!;
    const ba = perm[perm[xi + 1]! + yi]!;
    const bb = perm[perm[xi + 1]! + yi + 1]!;

    const x1 = lerp(grad(aa, xf, yf), grad(ba, xf - 1, yf), u);
    const x2 = lerp(grad(ab, xf, yf - 1), grad(bb, xf - 1, yf - 1), u);
    const n = lerp(x1, x2, v);
    return n < -1 ? -1 : n > 1 ? 1 : n;
  }
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function grad(hash: number, x: number, y: number): number {
  const h = hash & 7;
  return GRAD_X[h]! * x + GRAD_Y[h]! * y;
}
