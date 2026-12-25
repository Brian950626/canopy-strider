import { describe, expect, it } from 'vitest';
import { createConfig, type WeatherConfig } from '../../src/config';
import type { WindSampler } from '../../src/physics/WindField';
import { WeatherSystem } from '../../src/world/WeatherSystem';

const DT = 1 / 60;

function make(tweak: (w: WeatherConfig) => void = () => {}, seed = 3) {
  const settings = createConfig().weather;
  tweak(settings);
  return { weather: new WeatherSystem(settings, seed), settings };
}

/** Run for `seconds`, logging lightning phases and strikes. */
function run(weather: WeatherSystem, seconds: number, altitude = 0) {
  const strikes: number[] = [];
  const warnings: number[] = [];
  let t = 0;
  weather.onWarning = () => warnings.push(t);
  weather.onStrike = () => strikes.push(t);
  for (; t < seconds; t += DT) weather.update(DT, altitude, 0);
  return { strikes, warnings };
}

describe('WeatherSystem', () => {
  it('is clear and fully grippy at the swamp', () => {
    const { weather } = make();
    weather.update(DT, 0, 0);
    expect(weather.mist).toBe(0);
    expect(weather.storm).toBe(0);
    expect(weather.grip).toBe(1);
  });

  it('fills the mist band with fog that fades in across its lower edge', () => {
    const { weather, settings } = make();
    const m = settings.mist;
    weather.update(DT, (m.fromAltitude + m.toAltitude) / 2, 0);
    expect(weather.mist).toBeCloseTo(1, 9);
    weather.update(DT, m.fromAltitude, 0);
    expect(weather.mist).toBeCloseTo(0.5, 9);
    weather.update(DT, m.fromAltitude - m.edge, 0);
    expect(weather.mist).toBe(0);
  });

  it('snows in the thin air over the storm, and can be forced on or off', () => {
    const { weather, settings } = make();
    weather.update(DT, settings.snow.fromAltitude - settings.snow.edge, 0);
    expect(weather.snow).toBe(0);
    weather.update(DT, settings.snow.fromAltitude + settings.snow.edge, 0);
    expect(weather.snow).toBeCloseTo(1, 9);
    expect(weather.murk).toBeCloseTo(1, 9);
    weather.mode = 'clear';
    weather.update(DT, 9000, 0);
    expect(weather.murk).toBe(0);
    weather.mode = 'snow';
    weather.update(DT, 0, 0);
    expect([weather.mist, weather.storm, weather.snow]).toEqual([0, 0, 1]);
  });

  it('makes surfaces slippery inside the storm band', () => {
    const { weather, settings } = make();
    const s = settings.storm;
    weather.update(DT, (s.fromAltitude + s.toAltitude) / 2, 0);
    expect(weather.storm).toBeCloseTo(1, 9);
    expect(weather.grip).toBeCloseTo(s.grip, 9);
  });

  it('lets a forced mode override the altitude', () => {
    const { weather, settings } = make();
    weather.mode = 'storm';
    weather.update(DT, 0, 0);
    expect(weather.storm).toBe(1);
    expect(weather.grip).toBeCloseTo(settings.storm.grip, 9);
    weather.mode = 'clear';
    weather.update(DT, (settings.storm.fromAltitude + settings.storm.toAltitude) / 2, 0);
    expect(weather.storm).toBe(0);
    expect(weather.mist).toBe(0);
  });

  it('warns warningTime before every lightning strike, at a sensible interval', () => {
    const { weather, settings } = make();
    weather.mode = 'storm';
    const { strikes, warnings } = run(weather, 40);
    const s = settings.storm;
    expect(strikes.length).toBeGreaterThanOrEqual(3);
    strikes.forEach((strike, i) => expect(strike - warnings[i]!).toBeCloseTo(s.warningTime, 1));
    for (let i = 1; i < strikes.length; i++) {
      const gap = strikes[i]! - strikes[i - 1]!;
      expect(gap).toBeGreaterThanOrEqual(s.strikeIntervalMin + s.warningTime - 0.05);
      expect(gap).toBeLessThanOrEqual(s.strikeIntervalMax + s.warningTime + s.flashTime + 0.05);
    }
  });

  it('never strikes outside a storm', () => {
    const { weather } = make();
    weather.mode = 'clear';
    expect(run(weather, 60).strikes).toHaveLength(0);
  });

  it('is only scenery while no run is on: it flashes, but warns and strikes nobody', () => {
    const [live, scenery] = [make().weather, make().weather];
    live.mode = scenery.mode = 'storm';
    const seen: string[] = [];
    scenery.onWarning = () => seen.push('warning');
    scenery.onStrike = () => seen.push('strike');
    let flashes = 0;
    for (let t = 0; t < 40; t += DT) {
      live.update(DT, 0, 0);
      scenery.update(DT, 0, 0, false);
      expect(scenery.lightning).toEqual(live.lightning); // the same storm to look at
      if (scenery.lightning.phase === 'flash') flashes++;
    }
    expect(flashes).toBeGreaterThan(0);
    expect(seen).toEqual([]);
  });

  it('strikes at the same times for the same seed', () => {
    const a = make(undefined, 9).weather;
    const b = make(undefined, 9).weather;
    a.mode = b.mode = 'storm';
    expect(run(a, 30).strikes).toEqual(run(b, 30).strikes);
  });

  it('leans grass toward a gust before the gust arrives', () => {
    const { weather, settings } = make();
    const GUST: WindSampler = {
      sample: (_x, _y, t, out = { x: 0, y: 0 }) => ((out.x = t >= 5 ? 400 : 0), (out.y = 0), out),
      thermalLift: () => 0,
    };
    const before = 5 - settings.gustWarning.lead / 2;
    expect(GUST.sample(0, 0, before).x).toBe(0); // no wind here yet...
    expect(weather.gustTilt(GUST, 0, 0, before)).toBeGreaterThan(0); // ...but the grass already leans
    expect(weather.gustTilt(GUST, 0, 0, 1)).toBe(0);
    expect(weather.gustTilt(GUST, 0, 0, 6)).toBeLessThanOrEqual(settings.gustWarning.maxTilt);
  });

  it('waits a full interval when a storm fades mid-warning and comes back', () => {
    const { weather } = make();
    weather.mode = 'storm';
    let steps = 0;
    while (weather.lightning.phase !== 'warning' && steps++ < 60 * 30) weather.update(1 / 60, 0, 0);
    expect(weather.lightning.phase).toBe('warning');
    weather.mode = 'clear';
    weather.update(1 / 60, 0, 0);
    weather.mode = 'storm';
    weather.update(1 / 60, 0, 0);
    expect(weather.lightning.phase).toBe('idle');
  });

  it('reset() cancels a pending strike', () => {
    const { weather } = make();
    let strikes = 0;
    weather.onStrike = () => strikes++;
    weather.mode = 'storm';
    let steps = 0;
    while (weather.lightning.phase !== 'warning' && steps++ < 60 * 30) weather.update(1 / 60, 0, 0);
    weather.reset();
    for (let i = 0; i < 60 * 2; i++) weather.update(1 / 60, 0, 0);
    expect(strikes).toBe(0);
  });
});

describe('WeatherSystem strike redirect (a copper blossom drawing the bolt)', () => {
  it('moves a warned strike to the new x, so the warning and the bolt are both there', () => {
    const { weather, settings } = make((w) => {
      w.storm.strikeIntervalMin = w.storm.strikeIntervalMax = 0.5;
    });
    const storm = (settings.storm.fromAltitude + settings.storm.toAltitude) / 2;
    let struck: number | null = null;
    weather.onWarning = () => expect(weather.redirectStrike(1234)).toBe(true);
    weather.onStrike = (x) => (struck = x);
    for (let t = 0; t < 3 && struck === null; t += DT) {
      weather.update(DT, storm, 0);
      if (weather.lightning.phase === 'warning') expect(weather.lightning.x).toBe(1234);
    }
    expect(struck).toBe(1234);
  });

  it('refuses outside a warning: no strike is pending to move', () => {
    const { weather } = make();
    expect(weather.redirectStrike(50)).toBe(false);
    expect(weather.lightning.x).not.toBe(50);
  });
});
