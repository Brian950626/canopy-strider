import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import type { WindSampler } from '../../src/physics/WindField';
import { AirflowSight, airflowStreaks, type Streak } from '../../src/rendering/AirflowSight';

/** Steady east wind of `speed`; a thermal rising at x > 0 when `thermal`. */
function wind(speed: number, thermal = false): WindSampler {
  return {
    sample: (x, _y, _t, out = { x: 0, y: 0 }) => {
      out.x = speed;
      out.y = thermal && x > 0 ? -120 : 0;
      return out;
    },
    thermalLift: (x) => (thermal && x > 0 ? 120 : 0),
  };
}

const settings = () => createConfig().render.airflow;

describe('airflowStreaks', () => {
  it('draws streaks only inside the radius, pointing along the wind', () => {
    const s = settings();
    const out: Streak[] = [];
    airflowStreaks(wind(200), 1000, -2000, 0.3, s, out);
    expect(out.length).toBeGreaterThan(10);
    for (const k of out) {
      expect(Math.hypot(k.x0 - 1000, k.y0 + 2000)).toBeLessThanOrEqual(s.radius + s.travel + s.maxLength);
      const len = Math.hypot(k.x1 - k.x0, k.y1 - k.y0);
      expect((k.x1 - k.x0) / len).toBeGreaterThan(0.999);
      expect(k.alpha).toBeGreaterThan(0);
      expect(k.alpha).toBeLessThanOrEqual(1);
    }
  });

  it('draws nothing in still air', () => {
    const out: Streak[] = [];
    airflowStreaks(wind(0), 0, 0, 0, settings(), out);
    expect(out).toHaveLength(0);
  });

  it('makes stronger wind draw longer streaks', () => {
    const mean = (speed: number) => {
      const out: Streak[] = [];
      airflowStreaks(wind(speed), 0, 0, 0, settings(), out);
      return out.reduce((sum, k) => sum + Math.hypot(k.x1 - k.x0, k.y1 - k.y0), 0) / out.length;
    };
    expect(mean(180)).toBeGreaterThan(mean(60));
  });

  it('marks streaks inside a thermal so updrafts stand out', () => {
    const out: Streak[] = [];
    airflowStreaks(wind(50, true), 0, 0, 0, settings(), out);
    expect(out.some((k) => k.thermal)).toBe(true);
    expect(out.filter((k) => k.thermal).every((k) => k.x0 > -settings().travel)).toBe(true);
    expect(out.some((k) => !k.thermal)).toBe(true);
  });

  it('moves streaks downstream as time passes', () => {
    const at = (time: number) => {
      const out: Streak[] = [];
      airflowStreaks(wind(200), 0, 0, time, settings(), out);
      return out[0]!.x0;
    };
    expect(at(0.1)).toBeGreaterThan(at(0));
  });

  it('reuses the output array without growing it across frames', () => {
    const out: Streak[] = [];
    airflowStreaks(wind(200), 0, 0, 0, settings(), out);
    const n = out.length;
    const first = out[0];
    airflowStreaks(wind(200), 0, 0, 0.5, settings(), out);
    expect(out.length).toBe(n);
    expect(out[0]).toBe(first); // the same objects, refilled

  });
});

describe('AirflowSight fading', () => {
  it('fades in while active and out after, snapping when a fade rate is 0', () => {
    const s = settings();
    const sight = new AirflowSight(s);
    sight.update(0.05, true);
    expect(sight.visibility).toBeGreaterThan(0);
    expect(sight.visibility).toBeLessThan(1);
    s.fadeOut = 0;
    sight.update(0.05, false);
    expect(sight.visibility).toBe(0);
    s.fadeIn = 0;
    sight.update(0.05, true);
    expect(sight.visibility).toBe(1);
  });

  it('reports how many streaks the last render drew, 0 while hidden', () => {
    const sight = new AirflowSight(settings());
    sight.render(wind(200), 0, 0, 0);
    expect(sight.streakCount).toBe(0); // never shown yet
    sight.update(1, true);
    sight.render(wind(200), 0, 0, 0);
    expect(sight.streakCount).toBeGreaterThan(10);
    sight.update(1, false);
    sight.render(wind(200), 0, 0, 0);
    expect(sight.streakCount).toBe(0);
  });
});
