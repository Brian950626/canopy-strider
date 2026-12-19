import { describe, expect, it } from 'vitest';
import { SeededRandom } from '../../src/core/SeededRandom';

const take = (rng: SeededRandom, n: number) => Array.from({ length: n }, () => rng.next());

describe('SeededRandom', () => {
  it('produces the same sequence for the same seed', () => {
    expect(take(new SeededRandom(42), 50)).toEqual(take(new SeededRandom(42), 50));
  });

  it('produces different sequences for different seeds', () => {
    expect(take(new SeededRandom(1), 10)).not.toEqual(take(new SeededRandom(2), 10));
  });

  it('returns values in [0, 1)', () => {
    const rng = new SeededRandom(123);
    for (const v of take(rng, 10_000)) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('range(min, max) stays within bounds', () => {
    const rng = new SeededRandom(9);
    for (let i = 0; i < 1000; i++) {
      const v = rng.range(-3, 5);
      expect(v).toBeGreaterThanOrEqual(-3);
      expect(v).toBeLessThan(5);
    }
  });

  it('chance(p) is roughly calibrated', () => {
    const rng = new SeededRandom(77);
    let hits = 0;
    for (let i = 0; i < 10_000; i++) if (rng.chance(0.3)) hits++;
    expect(hits / 10_000).toBeGreaterThan(0.27);
    expect(hits / 10_000).toBeLessThan(0.33);
  });

  it('treats fractional seeds from a UI slider like their integer part', () => {
    expect(take(new SeededRandom(1337.6), 5)).toEqual(take(new SeededRandom(1337), 5));
  });
});
