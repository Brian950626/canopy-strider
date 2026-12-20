import { describe, expect, it } from 'vitest';
import { createConfig } from '../../../src/config';
import { applyAirflow } from '../../../src/entities/player/states/GlidingState';

const H = 1 / 240;

describe('applyAirflow', () => {
  it('leaves the velocity alone when it matches the wind (no airflow, no NaN)', () => {
    const glide = createConfig().abilities.glide;
    const vel = { x: 30, y: -40 };
    applyAirflow(vel, { x: 30, y: -40 }, glide, H);
    expect(vel).toEqual({ x: 30, y: -40 });
  });

  it('never adds speed relative to the air: lift only turns it, drag slows it', () => {
    const glide = createConfig().abilities.glide;
    for (const [vx, vy] of [
      [900, 0],
      [-900, 0],
      [600, 400],
      [-600, 400],
      [300, -700],
      [0, 500],
    ] as const) {
      const vel = { x: vx, y: vy };
      applyAirflow(vel, { x: 0, y: 0 }, glide, H);
      expect(Math.hypot(vel.x, vel.y)).toBeLessThanOrEqual(Math.hypot(vx, vy) + 1e-9);
    }
  });

  it('lifts upward whichever way it flies', () => {
    const glide = createConfig().abilities.glide;
    const right = { x: 800, y: 0 };
    const left = { x: -800, y: 0 };
    applyAirflow(right, { x: 0, y: 0 }, glide, H);
    applyAirflow(left, { x: 0, y: 0 }, glide, H);
    expect(right.y).toBeLessThan(0);
    expect(left.y).toBeLessThan(0);
    expect(right.y).toBeCloseTo(left.y, 9);
  });
});

describe('applyAirflow, review fixes', () => {
  it('never turns a climb past straight up, even with extreme lift and a long step', () => {
    const glide = { ...createConfig().abilities.glide, liftCoefficient: 0.05, maxLift: 20000 };
    const vel = { x: 0.15 * 1500, y: -Math.sqrt(1 - 0.15 * 0.15) * 1500 };
    applyAirflow(vel, { x: 0, y: 0 }, glide, 1 / 60);
    expect(vel.x).toBeGreaterThanOrEqual(-1e-9); // at most straight up, up to float error
  });
});
