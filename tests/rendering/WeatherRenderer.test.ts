import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../src/core/MathUtils';
import { boltPath } from '../../src/rendering/WeatherRenderer';

const JITTER = 90;
const SEGMENTS = 10;

describe('boltPath', () => {
  it('runs down the strike column, every vertex within half the jitter of it', () => {
    const out: Vec2[] = [];
    boltPath(300, -1000, -200, SEGMENTS, JITTER, null, out);
    expect(out).toHaveLength(SEGMENTS + 1);
    expect(out[0]).toEqual({ x: 300, y: -1000 });
    expect(out[SEGMENTS]!.y).toBe(-200);
    for (const p of out) expect(Math.abs(p.x - 300)).toBeLessThanOrEqual(JITTER / 2);
    for (let i = 1; i < out.length; i++) expect(out[i]!.y).toBeGreaterThan(out[i - 1]!.y);
  });

  it('ends on the target it struck (a sheltering branch or the player)', () => {
    const out: Vec2[] = [];
    boltPath(300, -1000, -200, SEGMENTS, JITTER, { x: 340, y: -600 }, out);
    expect(out[SEGMENTS]).toEqual({ x: 340, y: -600 });
    for (let i = 1; i < out.length; i++) expect(out[i]!.y).toBeGreaterThan(out[i - 1]!.y);
    for (const p of out.slice(0, SEGMENTS)) expect(Math.abs(p.x - 300)).toBeLessThanOrEqual(JITTER / 2);
  });

  it('draws nothing for a target above the view, and keeps one below it on the bottom edge', () => {
    const out: Vec2[] = [];
    boltPath(300, -1000, -200, SEGMENTS, JITTER, { x: 300, y: -1500 }, out);
    expect(out).toHaveLength(0); // the strike landed off screen above: no flat zigzag on the edge
    boltPath(300, -1000, -200, SEGMENTS, JITTER, { x: 300, y: 100 }, out);
    expect(out[SEGMENTS]!.y).toBe(-200);
    expect(out).toHaveLength(SEGMENTS + 1);
  });
});
