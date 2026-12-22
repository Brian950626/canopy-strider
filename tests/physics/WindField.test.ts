import { describe, expect, it } from 'vitest';
import { createConfig, type WindConfig } from '../../src/config';
import { CALM_WIND, WindField, type Thermal, type WindLayout } from '../../src/physics/WindField';

const STRAIGHT: WindLayout = { groundY: 0, topAltitude: 6000, trunkX: () => 0 };
const SWAYING: WindLayout = { groundY: 0, topAltitude: 6000, trunkX: (a) => 120 * Math.sin(a / 500) };

/** Wind settings with every component off; tests switch on what they need. */
function quiet(tweak: (w: WindConfig) => void = () => {}): WindConfig {
  const w = createConfig().physics.wind;
  w.baseX = 0;
  w.gustStrength = 0;
  w.thermalPulse = 0;
  w.swirlStrength = 0;
  w.thermalSpacing = 3000; // columns never overlap in altitude
  tweak(w);
  return w;
}

function midY(t: Thermal): number {
  return -(t.baseAltitude + t.height / 2);
}

describe('WindField thermals', () => {
  it('places one thermal every thermalSpacing of altitude, around the trunk, within the ranges', () => {
    const w = createConfig().physics.wind;
    const field = new WindField(w, 1337, SWAYING);
    expect(field.thermals).toHaveLength(Math.ceil((SWAYING.topAltitude - w.thermalStartAltitude) / w.thermalSpacing));
    field.thermals.forEach((t, i) => {
      expect(t.baseAltitude).toBeCloseTo(w.thermalStartAltitude + i * w.thermalSpacing, 9);
      expect(Math.abs(t.x - SWAYING.trunkX(t.baseAltitude + t.height / 2))).toBeLessThanOrEqual(w.thermalSpread);
      expect(t.radius).toBeGreaterThanOrEqual(w.thermalRadiusMin);
      expect(t.radius).toBeLessThanOrEqual(w.thermalRadiusMax);
      expect(t.height).toBeGreaterThanOrEqual(w.thermalHeightMin);
      expect(t.height).toBeLessThanOrEqual(w.thermalHeightMax);
      expect(t.strength).toBeGreaterThanOrEqual(w.thermalStrengthMin);
      expect(t.strength).toBeLessThanOrEqual(w.thermalStrengthMax);
    });
  });

  it('is the same for the same seed and different for another', () => {
    const w = createConfig().physics.wind;
    const xs = (seed: number) => new WindField(w, seed, STRAIGHT).thermals.map((t) => t.x);
    expect(xs(5)).toEqual(xs(5));
    expect(xs(5)).not.toEqual(xs(6));
  });

  it('blows straight up at the core of a thermal (negative y is up)', () => {
    const field = new WindField(quiet(), 1, STRAIGHT);
    const t = field.thermals[0]!;
    const wind = field.sample(t.x, midY(t), 3);
    expect(wind.y).toBeCloseTo(-t.strength, 9);
    expect(wind.x).toBeCloseTo(0, 12);
  });

  it('weakens smoothly from the core and is calm outside the column', () => {
    const field = new WindField(quiet(), 1, STRAIGHT);
    const t = field.thermals[0]!;
    expect(field.sample(t.x + t.radius / 2, midY(t), 0).y).toBeCloseTo(-t.strength * 0.5625, 9);
    expect(field.sample(t.x + t.radius + 1, midY(t), 0)).toEqual({ x: 0, y: 0 });
    const inside = field.sample(t.x + t.radius - 1e-6, midY(t), 0).y;
    expect(Math.abs(inside)).toBeLessThan(1e-6);
  });

  it('fades in at the bottom and out at the top of a column', () => {
    const field = new WindField(quiet(), 1, STRAIGHT);
    const t = field.thermals[1]!;
    expect(field.sample(t.x, -t.baseAltitude, 0).y).toBeCloseTo(0, 9);
    expect(field.sample(t.x, -(t.baseAltitude + t.height), 0).y).toBeCloseTo(0, 9);
    const low = field.sample(t.x, -(t.baseAltitude + 10), 0).y;
    expect(low).toBeLessThan(0);
    expect(low).toBeGreaterThan(-t.strength);
  });

  it('never pulls down inside a column, even with a pulse larger than 1', () => {
    const field = new WindField(quiet((w) => (w.thermalPulse = 3)), 1, STRAIGHT);
    const t = field.thermals[0]!;
    for (let i = 0; i < 200; i++) expect(field.sample(t.x, midY(t), i * 0.137).y).toBeLessThanOrEqual(0);
  });

  it('takes the strongest of overlapping columns instead of adding them up', () => {
    const w = quiet((s) => {
      s.thermalSpacing = 50;
      s.thermalSpread = 0;
      s.thermalHeightMin = s.thermalHeightMax = 1000;
      s.thermalStrengthMin = s.thermalStrengthMax = 300;
      s.thermalRadiusMin = s.thermalRadiusMax = 200;
    });
    const field = new WindField(w, 1, STRAIGHT);
    expect(field.sample(0, -2000, 0).y).toBeCloseTo(-300, 9);
  });

  it('swirls sideways inside a column only', () => {
    const field = new WindField(quiet((w) => (w.swirlStrength = 120)), 1, STRAIGHT);
    const t = field.thermals[0]!;
    let strongest = 0;
    for (let i = 0; i < 50; i++) strongest = Math.max(strongest, Math.abs(field.sample(t.x, midY(t), i * 0.1).x));
    expect(strongest).toBeGreaterThan(60);
    expect(field.sample(t.x + t.radius + 1, midY(t), 1).x).toBe(0);
  });
});

describe('WindField gusts', () => {
  it('blows around baseX within gustStrength, varying in space and time', () => {
    const field = new WindField(
      quiet((w) => {
        w.baseX = 40;
        w.gustStrength = 160;
        w.gustVertical = 0.35;
        w.thermalStrengthMin = w.thermalStrengthMax = 0;
      }),
      1,
      STRAIGHT,
    );
    const xs = new Set<string>();
    for (let i = 0; i < 400; i++) {
      const wind = field.sample(i * 37 - 3000, -i * 11, i * 0.05);
      expect(Math.abs(wind.x - 40)).toBeLessThanOrEqual(160);
      expect(Math.abs(wind.y)).toBeLessThanOrEqual(160 * 0.35 + 1e-9);
      xs.add(wind.x.toFixed(2));
    }
    expect(xs.size).toBeGreaterThan(200);
    expect(field.sample(100, -200, 0)).not.toEqual(field.sample(100, -200, 2));
  });

  it('is continuous', () => {
    const field = new WindField(createConfig().physics.wind, 3, STRAIGHT);
    for (let i = 0; i < 300; i++) {
      const x = i * 13.7 - 2000;
      const y = -i * 19.3;
      const a = field.sample(x, y, 1.5);
      const b = field.sample(x + 0.01, y + 0.01, 1.5);
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1);
    }
  });
});

describe('CALM_WIND', () => {
  it('is always still', () => {
    expect(CALM_WIND.sample(10, -20, 3)).toEqual({ x: 0, y: 0 });
  });
});

describe('WindField, review fixes', () => {
  it('keeps the swirl continuous where overlapping columns trade places', () => {
    const w = quiet((s) => {
      s.thermalSpacing = 300;
      s.thermalSpread = 0;
      s.thermalHeightMin = s.thermalHeightMax = 1000;
      s.thermalRadiusMin = 150;
      s.thermalRadiusMax = 250;
      s.thermalStrengthMin = 200;
      s.thermalStrengthMax = 600;
      s.swirlStrength = 200;
    });
    const field = new WindField(w, 4, STRAIGHT);
    let worst = 0;
    let prev = field.sample(40, 0, 0.7).x;
    for (let alt = 0.5; alt < 3000; alt += 0.5) {
      const x = field.sample(40, -alt, 0.7).x;
      worst = Math.max(worst, Math.abs(x - prev));
      prev = x;
    }
    expect(worst).toBeLessThan(5);
  });

  it('fades the swirl out with the pulse instead of cutting it off', () => {
    const field = new WindField(quiet((w) => ((w.thermalPulse = 3), (w.swirlStrength = 200))), 1, STRAIGHT);
    const t = field.thermals[0]!;
    let worst = 0;
    let prev = field.sample(t.x, midY(t), 0).x;
    for (let time = 0.001; time < 20; time += 0.001) {
      const x = field.sample(t.x, midY(t), time).x;
      worst = Math.max(worst, Math.abs(x - prev));
      prev = x;
    }
    expect(worst).toBeLessThan(5);
  });

  it('moves its thermals when rebuilt for another tree', () => {
    const field = new WindField(createConfig().physics.wind, 9, STRAIGHT);
    const before = field.thermals.map((t) => t.x);
    field.rebuild(9, { ...STRAIGHT, trunkX: () => 500 });
    expect(field.thermals.map((t) => t.x)).toEqual(before.map((x) => x + 500));
  });

  it('adds the tree’s fixed updrafts (gap columns) without moving the seeded ones', () => {
    const updraft = { x: 900, baseAltitude: 2000, height: 1200, radius: 260, strength: 600 };
    const plain = new WindField(quiet(), 5, STRAIGHT);
    const field = new WindField(quiet(), 5, { ...STRAIGHT, updrafts: [updraft] });
    expect(field.thermals.slice(0, plain.thermals.length)).toEqual(plain.thermals);
    expect(field.thermals).toHaveLength(plain.thermals.length + 1);
    expect(field.thermals.at(-1)).toMatchObject(updraft);
    expect(field.thermalLift(900, -2600, 1)).toBeCloseTo(600, 6); // core, mid-column, no pulse
    field.rebuild(5, { ...STRAIGHT, updrafts: [] });
    expect(field.thermals).toHaveLength(plain.thermals.length);
  });

  it('keeps a steady updraft at full strength with no pulse or swirl, so a gap can always be ridden', () => {
    const updraft = { x: 900, baseAltitude: 2000, height: 1200, radius: 260, strength: 600, steady: true };
    const w = quiet((s) => {
      s.thermalPulse = 2; // would swing a normal column down to nothing
      s.swirlStrength = 200;
    });
    const field = new WindField(w, 5, { ...STRAIGHT, updrafts: [updraft] });
    for (let t = 0; t < 20; t += 0.37) {
      expect(field.thermalLift(900, -2600, t)).toBeCloseTo(600, 6);
      expect(field.sample(900, -2600, t).x).toBeCloseTo(0, 6);
    }
  });
});

describe('WindField.thermalLift', () => {
  it('is the upward speed of the thermals alone', () => {
    const field = new WindField(quiet((w) => (w.swirlStrength = 120)), 1, STRAIGHT);
    const t = field.thermals[0]!;
    for (const dx of [0, t.radius * 0.4, t.radius * 0.8, t.radius * 1.2]) {
      expect(field.thermalLift(t.x + dx, midY(t), 2)).toBeCloseTo(-field.sample(t.x + dx, midY(t), 2).y, 9);
    }
  });

  it('ignores gusts', () => {
    const field = new WindField(
      quiet((w) => {
        w.gustStrength = 300;
        w.gustVertical = 1;
        w.thermalStrengthMin = w.thermalStrengthMax = 0;
      }),
      1,
      STRAIGHT,
    );
    let gusty = 0;
    for (let i = 0; i < 50; i++) {
      gusty = Math.max(gusty, Math.abs(field.sample(i * 50, -i * 30, i * 0.1).y));
      expect(field.thermalLift(i * 50, -i * 30, i * 0.1)).toBe(0);
    }
    expect(gusty).toBeGreaterThan(10);
  });

  it('is zero for calm wind', () => {
    expect(CALM_WIND.thermalLift(0, -100, 1)).toBe(0);
  });
});

describe('WindField with a floor (endless mode)', () => {
  it('keeps no thermal wholly under minAltitude, and the ones above are the same as without a floor', () => {
    const w = createConfig().physics.wind;
    const tall: WindLayout = { groundY: 0, topAltitude: 60000, trunkX: () => 0 };
    const all = new WindField(w, 7, tall).thermals;
    const floored = new WindField(w, 7, { ...tall, minAltitude: 40000 }).thermals;
    expect(floored.length).toBeLessThan(all.length / 2);
    for (const t of floored) expect(t.baseAltitude + t.height).toBeGreaterThanOrEqual(40000);
    expect(floored).toEqual(all.filter((t) => t.baseAltitude + t.height >= 40000));
  });
});
