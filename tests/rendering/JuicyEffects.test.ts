import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { EventBus } from '../../src/core/EventBus';
import type { GameEvents } from '../../src/core/GameEvents';
import { JuicyEffects } from '../../src/rendering/JuicyEffects';

const DT = 1 / 60;

function makeJuice(tweak: (s: ReturnType<typeof createConfig>['render']['juice']) => void = () => {}) {
  const settings = createConfig().render.juice;
  tweak(settings);
  return { juice: new JuicyEffects(settings, 1), settings };
}

function frozenSteps(juice: JuicyEffects): number {
  let n = 0;
  while (juice.consumeFrozenStep(DT)) n++;
  return n;
}

describe('JuicyEffects hitstop', () => {
  it('freezes for hitstopDuration worth of fixed steps', () => {
    const { juice } = makeJuice();
    juice.hitstop(3 * DT);
    expect(juice.frozen).toBe(true);
    expect(frozenSteps(juice)).toBe(3);
    expect(juice.frozen).toBe(false);
  });

  it('lets a new hit extend the freeze but never shorten it', () => {
    const { juice } = makeJuice();
    juice.hitstop(6 * DT);
    juice.hitstop(2 * DT);
    expect(frozenSteps(juice)).toBe(6);
  });

  it('does not freeze again for hits inside hitstopCooldown, but still shakes', () => {
    const { juice, settings } = makeJuice((s) => {
      s.hitstopDuration = 2 * DT;
      s.hitstopCooldown = 0.25;
      s.traumaDecay = 0;
    });
    juice.onGrappleHit();
    frozenSteps(juice);
    juice.updateFrame(0.1);
    juice.onGrappleHit();
    expect(juice.frozen).toBe(false);
    expect(juice.trauma).toBeCloseTo(Math.min(1, 2 * settings.hitTrauma), 12);
    juice.updateFrame(0.2);
    juice.onGrappleHit();
    expect(juice.frozen).toBe(true);
  });

  it('does not freeze when hitstopDuration is 0', () => {
    const { juice } = makeJuice((s) => (s.hitstopDuration = 0));
    juice.onGrappleHit();
    expect(juice.consumeFrozenStep(DT)).toBe(false);
  });

  it('freezes and shakes on a grapple:hit event from the bus', () => {
    const { juice, settings } = makeJuice();
    const bus = new EventBus<GameEvents>();
    juice.connect(bus);
    bus.emit('grapple:hit', { x: 0, y: 0, speed: 500 });
    expect(juice.frozen).toBe(true);
    expect(juice.trauma).toBeCloseTo(settings.hitTrauma, 12);
  });
});

describe('JuicyEffects screen shake', () => {
  it('caps trauma at 1 and decays it per real second', () => {
    const { juice, settings } = makeJuice();
    juice.addTrauma(0.8);
    juice.addTrauma(0.8);
    expect(juice.trauma).toBe(1);
    juice.updateFrame(0.25);
    expect(juice.trauma).toBeCloseTo(1 - settings.traumaDecay * 0.25, 12);
    juice.updateFrame(10);
    expect(juice.trauma).toBe(0);
  });

  it('does not shake without trauma', () => {
    const { juice } = makeJuice();
    juice.updateFrame(0.1);
    expect(juice.shakeOffset()).toEqual({ x: 0, y: 0 });
  });

  it('keeps the offset within maxOffset * trauma^2 and moves it over time', () => {
    const { juice, settings } = makeJuice((s) => (s.traumaDecay = 0));
    juice.addTrauma(0.5);
    const bound = settings.shakeMaxOffset * 0.25;
    const seen = new Set<string>();
    for (let i = 0; i < 120; i++) {
      juice.updateFrame(1 / 120);
      const o = juice.shakeOffset();
      expect(Math.abs(o.x)).toBeLessThanOrEqual(bound + 1e-9);
      expect(Math.abs(o.y)).toBeLessThanOrEqual(bound + 1e-9);
      seen.add(`${o.x.toFixed(3)},${o.y.toFixed(3)}`);
    }
    expect(seen.size).toBeGreaterThan(60);
  });
});

describe('JuicyEffects afterimage trail', () => {
  it('leaves no ghosts below trailMinSpeed', () => {
    const { juice, settings } = makeJuice();
    for (let i = 0; i < 30; i++) juice.recordTrail(i, 0, settings.trailMinSpeed - 1, 1, DT);
    expect(juice.ghosts).toHaveLength(0);
  });

  it('drops a ghost every trailInterval while fast, up to trailCount', () => {
    const { juice } = makeJuice((s) => {
      s.trailInterval = 2 * DT;
      s.trailCount = 4;
      s.trailLifetime = 10;
    });
    for (let i = 0; i < 6; i++) juice.recordTrail(i * 10, 0, 2000, 1, DT);
    expect(juice.ghosts.map((g) => g.x)).toEqual([0, 20, 40]);
    for (let i = 6; i < 40; i++) juice.recordTrail(i * 10, 0, 2000, -1, DT);
    expect(juice.ghosts).toHaveLength(4);
    expect(juice.ghosts.at(-1)?.facing).toBe(-1);
  });

  it('ages ghosts and removes them after trailLifetime, even once slow again', () => {
    const { juice } = makeJuice((s) => {
      s.trailInterval = DT;
      s.trailLifetime = 5 * DT;
    });
    juice.recordTrail(0, 0, 2000, 1, DT);
    expect(juice.ghosts).toHaveLength(1);
    for (let i = 0; i < 4; i++) juice.recordTrail(0, 0, 0, 1, DT);
    expect(juice.ghosts).toHaveLength(1);
    expect(juice.ghosts[0]!.age).toBeCloseTo(4 * DT, 12);
    juice.recordTrail(0, 0, 0, 1, DT);
    expect(juice.ghosts).toHaveLength(0);
  });

  it('clears the trail', () => {
    const { juice } = makeJuice((s) => (s.trailInterval = DT));
    juice.recordTrail(0, 0, 2000, 1, DT);
    juice.clearTrail();
    expect(juice.ghosts).toHaveLength(0);
  });
});
