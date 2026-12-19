import { describe, expect, it } from 'vitest';
import { GameLoop, type LoopSettings } from '../../src/core/GameLoop';

const DT = 1 / 60;

function makeLoop(overrides: Partial<LoopSettings> = {}) {
  const settings: LoopSettings = {
    fixedDt: DT,
    maxFrameTime: 0.25,
    maxSubSteps: 8,
    timeScale: 1,
    ...overrides,
  };
  const updates: number[] = [];
  const alphas: number[] = [];
  const loop = new GameLoop(settings, {
    update: (dt) => updates.push(dt),
    render: (alpha) => alphas.push(alpha),
  });
  return { loop, settings, updates, alphas };
}

describe('GameLoop', () => {
  it('runs one fixed update per fixedDt of elapsed time, always with dt = fixedDt', () => {
    const { loop, updates } = makeLoop();
    const report = loop.tick(DT * 3);
    expect(report.steps).toBe(3);
    expect(updates).toEqual([DT, DT, DT]);
  });

  it('carries fractional time across frames instead of dropping it', () => {
    const { loop } = makeLoop();
    expect(loop.tick(DT * 0.6).steps).toBe(0);
    expect(loop.tick(DT * 0.6).steps).toBe(1);
    expect(loop.tick(DT * 0.8).steps).toBe(1);
  });

  it('renders exactly once per tick with alpha = leftover fraction of a step', () => {
    const { loop, alphas } = makeLoop();
    const report = loop.tick(DT * 1.25);
    expect(alphas).toHaveLength(1);
    expect(report.alpha).toBeCloseTo(0.25, 6);
    expect(alphas[0]).toBeCloseTo(0.25, 6);
  });

  it('keeps alpha within [0, 1) for irregular frame times', () => {
    const { loop } = makeLoop();
    let seed = 7;
    for (let i = 0; i < 2000; i++) {
      seed = (seed * 16807) % 2147483647;
      const frame = (seed / 2147483647) * 0.05;
      const { alpha } = loop.tick(frame);
      expect(alpha).toBeGreaterThanOrEqual(0);
      expect(alpha).toBeLessThan(1);
    }
  });

  it('simulates the same number of steps regardless of display refresh rate', () => {
    for (const hz of [30, 60, 75, 120, 144, 165, 240]) {
      const { loop } = makeLoop();
      let steps = 0;
      for (let i = 0; i < hz * 10; i++) steps += loop.tick(1 / hz).steps;
      expect(steps, `${hz} Hz`).toBe(600);
    }
  });

  it('caps sub-steps after a long stall and drops whole excess steps (no spiral of death)', () => {
    const { loop } = makeLoop({ maxSubSteps: 5, maxFrameTime: 1 });
    const report = loop.tick(1);
    expect(report.steps).toBe(5);
    expect(report.droppedTime).toBeCloseTo(55 * DT, 6);
    expect(loop.tick(0).steps).toBe(0);
  });

  it('clamps a single frame to maxFrameTime', () => {
    const { loop } = makeLoop({ maxFrameTime: 0.1, maxSubSteps: 100 });
    expect(loop.tick(5).steps).toBe(6);
  });

  it('pauses the simulation when timeScale is 0 but keeps rendering', () => {
    const { loop, alphas } = makeLoop({ timeScale: 0 });
    expect(loop.tick(0.5).steps).toBe(0);
    expect(alphas).toHaveLength(1);
  });

  it('runs in slow motion with timeScale 0.5', () => {
    const { loop } = makeLoop({ timeScale: 0.5 });
    let steps = 0;
    for (let i = 0; i < 60; i++) steps += loop.tick(DT).steps;
    expect(steps).toBe(30);
  });

  it('ignores negative, NaN and infinite frame times', () => {
    const { loop } = makeLoop();
    expect(loop.tick(-1).steps).toBe(0);
    expect(loop.tick(Number.NaN).steps).toBe(0);
    expect(loop.tick(Number.POSITIVE_INFINITY).steps).toBe(0);
    expect(loop.tick(DT).steps).toBe(1);
  });

  it('reads settings live so DevPanel edits apply on the next tick', () => {
    const { loop, settings } = makeLoop();
    settings.timeScale = 0;
    expect(loop.tick(DT * 4).steps).toBe(0);
    settings.timeScale = 1;
    settings.maxSubSteps = 2;
    expect(loop.tick(DT * 4).steps).toBe(2);
  });

  it('treats a fractional maxSubSteps from a slider as its floor, minimum 1', () => {
    const { loop, settings } = makeLoop();
    settings.maxSubSteps = 2.7;
    expect(loop.tick(DT * 5).steps).toBe(2);
    settings.maxSubSteps = 0;
    expect(loop.tick(DT * 5).steps).toBe(1);
  });

  it('reset() discards accumulated time', () => {
    const { loop } = makeLoop();
    loop.tick(DT * 0.9);
    loop.reset();
    expect(loop.tick(DT * 0.2).steps).toBe(0);
  });

  it('reset() also ignores the next frame, so returning to a hidden tab does not burst sub-steps', () => {
    const { loop } = makeLoop();
    loop.reset();
    const report = loop.tick(30);
    expect(report.steps).toBe(0);
    expect(report.droppedTime).toBe(0);
    expect(loop.tick(DT).steps).toBe(1);
  });

  it('counts total simulated steps', () => {
    const { loop } = makeLoop();
    loop.tick(DT * 2);
    loop.tick(DT * 3);
    expect(loop.totalSteps).toBe(5);
  });

  it('rejects a non-positive fixedDt', () => {
    expect(() => makeLoop({ fixedDt: 0 })).toThrow(/fixedDt/);
    expect(() => makeLoop({ fixedDt: -1 })).toThrow(/fixedDt/);
  });
});
