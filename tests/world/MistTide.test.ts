import { describe, expect, it } from 'vitest';
import { createConfig, type TideConfig } from '../../src/config';
import { MistTide, fallSurface } from '../../src/world/MistTide';

const STEP = 1 / 60;

function make(overrides: Partial<TideConfig> = {}) {
  const cfg: TideConfig = { ...createConfig().world.endless.tide, startAltitude: -400, delay: 10, startSpeed: 10, acceleration: 0.1, maxSpeed: 30, maxLag: 0, catchUpSpeed: 400, sinkDepth: 120, ...overrides };
  const tide = new MistTide(cfg);
  tide.reset(true);
  return { tide, cfg };
}

function run(tide: MistTide, seconds: number, best = 0, running = true) {
  for (let i = 0; i < Math.round(seconds / STEP); i++) tide.update(STEP, running, best);
}

describe('MistTide', () => {
  it('waits below the swamp until the climb clock runs', () => {
    const { tide } = make();
    run(tide, 60, 0, false);
    expect(tide.altitude).toBe(-400);
  });

  it('holds still for `delay` seconds of the climb, then rises', () => {
    const { tide } = make();
    run(tide, 9.9);
    expect(tide.altitude).toBe(-400);
    run(tide, 1.1);
    expect(tide.altitude).toBeGreaterThan(-395);
  });

  it('speeds up from startSpeed to maxSpeed and no further', () => {
    const { tide } = make();
    run(tide, 11);
    expect(tide.speed).toBeCloseTo(10.1, 1);
    run(tide, 100);
    expect(tide.speed).toBeCloseTo(20.1, 1);
    run(tide, 1000);
    expect(tide.speed).toBe(30);
    const before = tide.altitude;
    run(tide, 10);
    expect(tide.altitude - before).toBeCloseTo(300, 3);
  });

  it('closes in to maxLag below the best altitude, and never sinks back', () => {
    const { tide } = make({ maxLag: 3000 });
    run(tide, 30, 8000);
    expect(tide.altitude).toBeGreaterThanOrEqual(5000);
    expect(tide.altitude).toBeLessThan(5300);
    const high = tide.altitude;
    run(tide, 1, 0);
    expect(tide.altitude).toBeGreaterThan(high);
  });

  it('catches up at catchUpSpeed, never in a jump onto a climber who fell back', () => {
    const { tide } = make({ maxLag: 3000 });
    run(tide, 9.9, 8000);
    let last = tide.altitude;
    for (let i = 0; i < 300; i++) {
      tide.update(STEP, true, 8000);
      expect(tide.altitude - last).toBeLessThanOrEqual(400 * STEP + 1e-9);
      last = tide.altitude;
    }
    expect(last).toBeGreaterThan(1000); // but it does chase
  });

  it('does not chase the climber when maxLag is 0', () => {
    const { tide } = make({ maxLag: 0 });
    run(tide, 11, 8000);
    expect(tide.altitude).toBeLessThan(0);
  });

  it('gives the head start of `delay` even to a fast climber', () => {
    const { tide } = make({ maxLag: 3000 });
    run(tide, 9, 8000);
    expect(tide.altitude).toBe(-400);
  });

  it('is nowhere when the run has no tide', () => {
    const { tide } = make();
    tide.reset(false);
    run(tide, 100, 9000);
    expect(tide.active).toBe(false);
    expect(tide.altitude).toBe(-Infinity);
    expect(tide.speed).toBe(0);
  });

  it('starts over on reset', () => {
    const { tide } = make();
    run(tide, 100);
    tide.reset(true);
    expect(tide.altitude).toBe(-400);
    run(tide, 9);
    expect(tide.altitude).toBe(-400);
  });

  it('never sinks for negative speeds from the DevPanel', () => {
    const { tide } = make({ startSpeed: -50, acceleration: -1, maxSpeed: -5 });
    run(tide, 30);
    expect(tide.altitude).toBe(-400);
  });
});

describe('fallSurface', () => {
  it('is nothing over the swamp without a tide', () => {
    const { tide } = make();
    tide.reset(false);
    expect(fallSurface(null, 300, tide)).toBeNull();
  });

  it('is the cloud floor, floorDepth deep, without a tide', () => {
    const { tide } = make();
    tide.reset(false);
    expect(fallSurface(9500, 300, tide)).toEqual({ cause: 'clouds', altitude: 9500, killAltitude: 9200 });
  });

  it('is the tide, sinkDepth deep, once it stands above the cloud floor or the swamp', () => {
    const { tide } = make({ startAltitude: 9600 });
    expect(fallSurface(9500, 300, tide)).toEqual({ cause: 'tide', altitude: 9600, killAltitude: 9480 });
    expect(fallSurface(null, 300, tide)).toEqual({ cause: 'tide', altitude: 9600, killAltitude: 9480 });
  });

  it('stays the clouds while the tide is well under them', () => {
    const { tide } = make({ startAltitude: 9300 });
    expect(fallSurface(9500, 300, tide)).toEqual({ cause: 'clouds', altitude: 9500, killAltitude: 9200 });
  });

  it('never moves the line in a jump as the tide comes up through the clouds', () => {
    const { tide } = make({ startAltitude: 9000 });
    let last = fallSurface(9500, 300, tide)!;
    for (; tide.altitude < 9800; tide.altitude += 1) {
      const now = fallSurface(9500, 300, tide)!;
      expect(now.killAltitude - last.killAltitude).toBeLessThanOrEqual(1);
      expect(now.altitude - last.altitude).toBeLessThanOrEqual(1);
      last = now;
    }
    expect(last.cause).toBe('tide');
  });

  it('keeps the cloud line when the tide lets the climber sink deeper than the clouds do', () => {
    const { tide } = make({ startAltitude: 9501, sinkDepth: 600 });
    expect(fallSurface(9500, 300, tide)).toEqual({ cause: 'clouds', altitude: 9501, killAltitude: 9200 });
  });
});
