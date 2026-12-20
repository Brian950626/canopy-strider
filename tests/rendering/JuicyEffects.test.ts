import { describe, expect, it } from 'vitest';
import { createConfig, type FeelConfig } from '../../src/config';
import { EventBus } from '../../src/core/EventBus';
import type { GameEvents } from '../../src/core/GameEvents';
import { JuicyEffects } from '../../src/rendering/JuicyEffects';

const DT = 1 / 60;

function makeJuice(
  tweak: (s: ReturnType<typeof createConfig>['render']['juice']) => void = () => {},
  tweakFeel: (f: FeelConfig) => void = () => {},
) {
  const config = createConfig();
  const settings = config.render.juice;
  const feel = config.abilities.feel;
  tweak(settings);
  tweakFeel(feel);
  return { juice: new JuicyEffects(settings, feel, 1), settings, feel };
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

describe('JuicyEffects squash and stretch', () => {
  it('is neutral at rest', () => {
    const { juice } = makeJuice();
    expect(juice.squash.along).toBe(1);
    expect(juice.squash.across).toBe(1);
  });

  it('stretches along the impulse axis and keeps the area', () => {
    const { juice } = makeJuice();
    juice.squashImpulse(0.4, Math.PI / 4);
    const s = juice.squash;
    expect(s.along).toBeCloseTo(1.4, 12);
    expect(s.along * s.across).toBeCloseTo(1, 12);
    expect(s.angle).toBeCloseTo(Math.PI / 4, 12);
  });

  it('springs back to rest within a second', () => {
    const { juice } = makeJuice();
    juice.squashImpulse(-0.3, Math.PI / 2);
    for (let i = 0; i < 60; i++) juice.stepSquash(DT);
    expect(Math.abs(juice.squash.along - 1)).toBeLessThan(0.01);
  });

  it('lets a weaker impulse not cut a stronger one short', () => {
    const { juice } = makeJuice();
    juice.squashImpulse(0.4, 0);
    juice.squashImpulse(0.1, 1);
    expect(juice.squash.along).toBeCloseTo(1.4, 12);
    expect(juice.squash.angle).toBe(0);
  });

  it('stays bounded and positive at the slider extremes', () => {
    const { juice } = makeJuice(undefined, (f) => {
      f.squashStiffness = 3000;
      f.squashDamping = 0;
    });
    juice.squashImpulse(5, 0);
    for (let i = 0; i < 600; i++) {
      juice.stepSquash(DT);
      expect(juice.squash.along).toBeGreaterThan(0);
      expect(juice.squash.along).toBeLessThan(4);
      expect(Number.isFinite(juice.squash.across)).toBe(true);
    }
  });
});

describe('JuicyEffects dash and landing reactions', () => {
  function connected(tweakFeel: (f: FeelConfig) => void = () => {}) {
    const made = makeJuice((s) => (s.traumaDecay = 0), tweakFeel);
    const bus = new EventBus<GameEvents>();
    made.juice.connect(bus);
    return { ...made, bus };
  }

  it('shakes a little and stretches along the dash on dash:start', () => {
    const { juice, feel, bus } = connected();
    bus.emit('dash:start', { x: 0, y: 0, dirX: 0, dirY: -1 });
    expect(juice.trauma).toBeCloseTo(feel.dashTrauma, 12);
    expect(juice.squash.along).toBeCloseTo(1 + feel.dashStretch, 12);
    expect(juice.squash.angle).toBeCloseTo(-Math.PI / 2, 12);
    expect(juice.frozen).toBe(false);
  });

  it('freezes briefly, shakes and squashes on dash:impact', () => {
    const { juice, feel, bus } = connected();
    bus.emit('dash:impact', { speed: 1150 });
    expect(juice.frozen).toBe(true);
    expect(juice.trauma).toBeCloseTo(feel.dashImpactTrauma, 12);
    expect(juice.squash.along).toBeLessThan(1);
  });

  it('squashes on a hard landing in proportion to the speed, and not on a soft one', () => {
    const { juice, feel, bus } = connected();
    bus.emit('player:land', { speed: feel.minLandSquashSpeed - 1 });
    expect(juice.squash.along).toBe(1);
    bus.emit('player:land', { speed: feel.minLandSquashSpeed + 400 });
    const expected = Math.min(feel.maxLandSquash, feel.landSquashPerSpeed * 400);
    expect(juice.squash.along).toBeCloseTo(1 - expected, 12);
    expect(juice.squash.angle).toBeCloseTo(Math.PI / 2, 12);
  });

  it('leaves a ghost every dashTrailInterval while dashing', () => {
    const { juice } = makeJuice(
      (s) => {
        s.trailInterval = 10 * DT;
        s.trailLifetime = 10;
        s.trailCount = 20;
      },
      (f) => (f.dashTrailInterval = DT),
    );
    for (let i = 0; i < 5; i++) juice.recordTrail(i, 0, 2000, 1, DT, true);
    expect(juice.ghosts).toHaveLength(5);
  });
});

describe('JuicyEffects squash pivot', () => {
  it('stretches a dash about the body centre and squashes a landing at the feet', () => {
    const { juice } = makeJuice();
    juice.onDashStart(1, 0);
    expect(juice.squash.pivot).toBe('centre');
    juice.squashImpulse(0, 0); // keeps the stronger one
    for (let i = 0; i < 120; i++) juice.stepSquash(DT);
    juice.onLand(5000);
    expect(juice.squash.pivot).toBe('feet');
  });

  it('keeps the shape within [-0.5, 0.8] of rest', () => {
    const stretched = makeJuice().juice;
    stretched.squashImpulse(5, 0);
    expect(stretched.squash.along).toBeCloseTo(1.8, 12);
    const squashed = makeJuice().juice;
    squashed.squashImpulse(-5, 0);
    expect(squashed.squash.along).toBeCloseTo(0.5, 12);
  });
});

describe('JuicyEffects, review fixes', () => {
  it('lets a dash impact squash override the dash stretch still in flight', () => {
    const { juice } = makeJuice();
    juice.onDashStart(0, 1);
    juice.stepSquash(DT);
    juice.onDashImpact();
    expect(juice.squash.along).toBeLessThan(1);
    expect(juice.squash.pivot).toBe('feet');
  });

  it('does not leave two ghosts on the same spot (the dash wind-up step)', () => {
    const { juice } = makeJuice(undefined, (f) => (f.dashTrailInterval = DT));
    juice.recordTrail(10, 20, 2000, 1, DT, true);
    juice.recordTrail(10, 20, 2000, 1, DT, true);
    expect(juice.ghosts).toHaveLength(1);
  });

  it('resets freeze, shake, squash and trail', () => {
    const { juice } = makeJuice((s) => (s.trailInterval = DT));
    juice.onDashImpact();
    juice.recordTrail(0, 0, 2000, 1, DT);
    juice.reset();
    expect(juice.frozen).toBe(false);
    expect(juice.trauma).toBe(0);
    expect(juice.squash.along).toBe(1);
    expect(juice.ghosts).toHaveLength(0);
  });
});
