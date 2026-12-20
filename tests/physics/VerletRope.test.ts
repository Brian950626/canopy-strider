import { describe, expect, it } from 'vitest';
import { VerletRope } from '../../src/physics/VerletRope';

const DT = 1 / 60;
const GRAVITY = 2600;

function makeRope(overrides: Partial<{ segments: number; iterations: number; damping: number; straightenFrom: number }> = {}) {
  const settings = { segments: 12, iterations: 20, damping: 0.98, straightenFrom: 0.97, ...overrides };
  return { rope: new VerletRope(settings), settings };
}

/** Largest distance of any particle from the straight line start-end. */
function maxDeviation(rope: VerletRope): number {
  const a = rope.point(0);
  const b = rope.point(rope.pointCount - 1);
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  let worst = 0;
  for (let i = 0; i < rope.pointCount; i++) {
    const p = rope.point(i);
    worst = Math.max(worst, Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / len);
  }
  return worst;
}

function longestSegment(rope: VerletRope): number {
  let worst = 0;
  for (let i = 0; i < rope.pointCount - 1; i++) {
    const p = rope.point(i);
    const q = rope.point(i + 1);
    worst = Math.max(worst, Math.hypot(q.x - p.x, q.y - p.y));
  }
  return worst;
}

describe('VerletRope', () => {
  it('lays segments + 1 particles evenly on the line between the ends on reset', () => {
    const { rope } = makeRope({ segments: 4 });
    rope.reset({ x: 0, y: 0 }, { x: 400, y: 0 }, 400);
    expect(rope.pointCount).toBe(5);
    expect(rope.point(2)).toEqual({ x: 200, y: 0 });
    expect(rope.length).toBe(400);
  });

  it('pins the first particle to the start and the last to the end every step', () => {
    const { rope } = makeRope();
    rope.reset({ x: 0, y: 0 }, { x: 0, y: 300 }, 300);
    rope.step(DT, { x: 10, y: -5 }, { x: 200, y: 220 }, GRAVITY);
    expect(rope.point(0)).toEqual({ x: 10, y: -5 });
    expect(rope.point(rope.pointCount - 1)).toEqual({ x: 200, y: 220 });
  });

  it('stays straight when the ends are a full rope length apart', () => {
    const { rope } = makeRope();
    rope.reset({ x: 0, y: 0 }, { x: 300, y: 0 }, 300);
    for (let i = 0; i < 120; i++) rope.step(DT, { x: 0, y: 0 }, { x: 300, y: 0 }, GRAVITY);
    expect(maxDeviation(rope)).toBeLessThan(0.5);
  });

  it('sags below the chord when the ends are closer than the rope length', () => {
    const { rope } = makeRope();
    rope.reset({ x: 0, y: 0 }, { x: 100, y: 0 }, 300);
    for (let i = 0; i < 180; i++) rope.step(DT, { x: 0, y: 0 }, { x: 100, y: 0 }, GRAVITY);
    const middle = rope.point(Math.floor(rope.pointCount / 2));
    expect(middle.y).toBeGreaterThan(60);
  });

  it('keeps a slack rope close to its rest length per segment', () => {
    const { rope } = makeRope();
    rope.reset({ x: 0, y: 0 }, { x: 100, y: 0 }, 300);
    for (let i = 0; i < 180; i++) rope.step(DT, { x: 0, y: 0 }, { x: 100, y: 0 }, GRAVITY);
    expect(longestSegment(rope)).toBeLessThan((300 / 12) * 1.05);
  });

  it('follows an end swinging on a circle without stretching far', () => {
    const { rope } = makeRope();
    const L = 300;
    rope.reset({ x: 0, y: 0 }, { x: L, y: 0 }, L);
    let worst = 0;
    for (let i = 0; i < 180; i++) {
      const angle = i * 0.05;
      rope.step(DT, { x: 0, y: 0 }, { x: L * Math.cos(angle), y: L * Math.sin(angle) }, GRAVITY);
      worst = Math.max(worst, longestSegment(rope));
    }
    expect(worst).toBeLessThan((L / 12) * 1.1);
  });

  it('interpolates particles between the last two steps for rendering', () => {
    const { rope } = makeRope({ segments: 2 });
    rope.reset({ x: 0, y: 0 }, { x: 0, y: 100 }, 100);
    rope.step(DT, { x: 0, y: 0 }, { x: 40, y: 100 }, 0);
    const end = rope.point(2, 0.5);
    expect(end.x).toBeCloseTo(20, 9);
    expect(end.y).toBeCloseTo(100, 9);
  });

  it('holds its pose for a frozen step, so rendering stays still', () => {
    const { rope } = makeRope({ segments: 4 });
    rope.reset({ x: 0, y: 0 }, { x: 100, y: 0 }, 200);
    rope.step(DT, { x: 0, y: 0 }, { x: 120, y: 30 }, GRAVITY);
    rope.hold();
    for (let i = 0; i < rope.pointCount; i++) expect(rope.point(i, 0)).toEqual(rope.point(i, 1));
  });

  it('keeps its Verlet momentum through a hold', () => {
    const swingEnd = (i: number) => ({ x: 150 * Math.cos(i * 0.2), y: 150 * Math.sin(i * 0.2) });
    const run = (withHold: boolean) => {
      const { rope } = makeRope({ segments: 6 });
      rope.reset({ x: 0, y: 0 }, swingEnd(0), 300); // slack, so the interior keeps momentum
      for (let i = 1; i <= 5; i++) rope.step(DT, { x: 0, y: 0 }, swingEnd(i), GRAVITY);
      if (withHold) rope.hold();
      for (let i = 6; i <= 8; i++) rope.step(DT, { x: 0, y: 0 }, swingEnd(i), GRAVITY);
      return Array.from({ length: rope.pointCount }, (_, i) => rope.point(i));
    };
    expect(run(true)).toEqual(run(false));
  });

  it('rebuilds its particles when the segment setting changes', () => {
    const { rope, settings } = makeRope({ segments: 8 });
    rope.reset({ x: 0, y: 0 }, { x: 0, y: 160 }, 160);
    settings.segments = 4;
    rope.step(DT, { x: 0, y: 0 }, { x: 0, y: 160 }, GRAVITY);
    expect(rope.pointCount).toBe(5);
  });

  it('can change its length while keeping the particle count', () => {
    const { rope } = makeRope();
    rope.reset({ x: 0, y: 0 }, { x: 0, y: 300 }, 300);
    rope.setLength(150);
    expect(rope.length).toBe(150);
    expect(rope.pointCount).toBe(13);
  });
});
