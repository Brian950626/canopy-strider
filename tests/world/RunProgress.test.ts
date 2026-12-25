import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { RunProgress } from '../../src/world/RunProgress';

const SUMMIT = 5000;

function make(total = 12) {
  const unlocks = createConfig().abilities.unlocks;
  return { run: new RunProgress(unlocks, total), unlocks };
}

describe('RunProgress', () => {
  it('starts the clock on the first input and stops it at the summit', () => {
    const { run } = make();
    run.update(1, 0, SUMMIT);
    expect(run.time).toBe(0);
    run.begin();
    run.update(0.5, 100, SUMMIT);
    run.update(0.25, 200, SUMMIT);
    expect(run.time).toBeCloseTo(0.75, 9);
    expect(run.update(0.1, SUMMIT, SUMMIT)).toBe(true); // just finished
    expect(run.finished).toBe(true);
    expect(run.update(1, SUMMIT + 50, SUMMIT)).toBe(false); // only once
    expect(run.time).toBeCloseTo(0.85, 9);
  });

  it('does not finish below the summit and keeps the best altitude', () => {
    const { run } = make();
    run.begin();
    run.update(0.1, 3000, SUMMIT);
    run.update(0.1, 1200, SUMMIT);
    expect(run.finished).toBe(false);
    expect(run.bestAltitude).toBe(3000);
  });

  it('unlocks each ability once, when its seed threshold is crossed', () => {
    const { run, unlocks } = make();
    const first = unlocks.doubleDash.seeds;
    const second = unlocks.airflowSight.seeds;
    expect(first).toBeLessThan(second);
    const got: string[] = [];
    for (let i = 0; i < second; i++) got.push(...run.addSeeds(1));
    expect(got).toEqual(['doubleDash', 'airflowSight']);
    expect(run.addSeeds(1)).toEqual([]);
    expect(run.has('doubleDash')).toBe(true);
    expect(run.has('airflowSight')).toBe(true);
  });

  it('unlocks several at once when many seeds come in one go', () => {
    const { run } = make();
    expect(run.addSeeds(12)).toEqual(['doubleDash', 'airflowSight']);
    expect(run.seeds).toBe(12);
  });

  it('counts no seed and unlocks nothing once the run is over', () => {
    const { run, unlocks } = make();
    run.addSeeds(unlocks.doubleDash.seeds - 1);
    run.end();
    expect(run.addSeeds(12)).toEqual([]);
    expect(run.seeds).toBe(unlocks.doubleDash.seeds - 1);
    expect(run.unlocked()).toEqual([]);
  });

  it('follows threshold changes live (DevPanel)', () => {
    const { run, unlocks } = make();
    run.addSeeds(2);
    expect(run.has('doubleDash')).toBe(false);
    unlocks.doubleDash.seeds = 2;
    expect(run.has('doubleDash')).toBe(true);
  });

  it('remembers when debug tools helped, until the next climb', () => {
    const { run } = make();
    expect(run.assisted).toBe(false);
    run.markAssisted();
    expect(run.assisted).toBe(true);
    run.reset();
    expect(run.assisted).toBe(false);
  });

  it('reset() starts a fresh run', () => {
    const { run } = make();
    run.begin();
    run.addSeeds(9);
    run.update(2, SUMMIT, SUMMIT);
    run.reset(10);
    expect(run).toMatchObject({ time: 0, seeds: 0, finished: false, started: false, bestAltitude: 0, total: 10 });
    expect(run.has('doubleDash')).toBe(false);
  });
});

describe('RunProgress endless', () => {
  it('never finishes on altitude with no summit, and ends once on a fall', () => {
    const { run } = make();
    run.begin();
    expect(run.update(0.5, 50000, Infinity)).toBe(false);
    expect(run.bestAltitude).toBe(50000);
    expect(run.end()).toBe(true);
    expect(run.finished).toBe(true);
    expect(run.end()).toBe(false); // only once
    run.update(1, 60000, Infinity);
    expect(run.time).toBeCloseTo(0.5, 9); // the clock stopped at the fall
  });
});
