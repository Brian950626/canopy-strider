import { describe, expect, it } from 'vitest';
import { PerlinNoise } from '../../src/core/PerlinNoise';

function samples(noise: PerlinNoise, count = 2000): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i++) out.push(noise.noise2(i * 0.137 + 0.05, i * 0.071 - 3.3));
  return out;
}

describe('PerlinNoise', () => {
  it('gives the same field for the same seed', () => {
    expect(samples(new PerlinNoise(42))).toEqual(samples(new PerlinNoise(42)));
  });

  it('gives a different field for a different seed', () => {
    expect(samples(new PerlinNoise(42))).not.toEqual(samples(new PerlinNoise(43)));
  });

  it('is zero on the integer lattice', () => {
    const noise = new PerlinNoise(7);
    for (let x = -3; x <= 3; x++) for (let y = -3; y <= 3; y++) expect(noise.noise2(x, y)).toBeCloseTo(0, 12);
  });

  it('stays within [-1, 1] and actually varies', () => {
    const values = samples(new PerlinNoise(9), 5000);
    const min = Math.min(...values);
    const max = Math.max(...values);
    expect(min).toBeGreaterThanOrEqual(-1);
    expect(max).toBeLessThanOrEqual(1);
    expect(max - min).toBeGreaterThan(0.8);
  });

  it('is continuous: a tiny step gives a tiny change', () => {
    const noise = new PerlinNoise(3);
    for (let i = 0; i < 500; i++) {
      const x = i * 0.3719;
      const y = i * 0.1931;
      expect(Math.abs(noise.noise2(x + 1e-4, y) - noise.noise2(x, y))).toBeLessThan(1e-3);
      expect(Math.abs(noise.noise2(x, y + 1e-4) - noise.noise2(x, y))).toBeLessThan(1e-3);
    }
  });

  it('works for large and negative coordinates', () => {
    const noise = new PerlinNoise(5);
    const v = noise.noise2(-123456.789, 98765.4321);
    expect(Number.isFinite(v)).toBe(true);
    expect(Math.abs(v)).toBeLessThanOrEqual(1);
  });
});
