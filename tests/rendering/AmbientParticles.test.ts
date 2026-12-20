import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { AmbientParticles } from '../../src/rendering/AmbientParticles';

const VIEW = { left: -640, top: -800, right: 640, bottom: 0 };
const DENSITY = { fireflies: 1, petals: 0.5, spores: 0, clouds: 0 };

function make(seed = 2) {
  const settings = createConfig().render.particles;
  return { particles: new AmbientParticles(settings, seed), settings };
}

describe('AmbientParticles', () => {
  it('keeps maxPerKind * density particles of each kind', () => {
    const { particles, settings } = make();
    particles.update(1 / 60, VIEW, DENSITY, 0);
    const count = (kind: string) => particles.list.filter((p) => p.kind === kind).length;
    expect(count('fireflies')).toBe(settings.maxPerKind);
    expect(count('petals')).toBe(Math.round(settings.maxPerKind * 0.5));
    expect(count('spores')).toBe(0);
  });

  it('keeps every particle inside the view as they drift and the view moves', () => {
    const { particles } = make();
    let view = { ...VIEW };
    // Collect strays and assert once: tens of thousands of expect() calls made this test
    // time out when the machine was busy.
    const outside: string[] = [];
    for (let i = 0; i < 600; i++) {
      view = { left: view.left + 3, right: view.right + 3, top: view.top - 4, bottom: view.bottom - 4 };
      particles.update(1 / 60, view, DENSITY, 0.5);
      for (const p of particles.list) {
        if (p.x < view.left || p.x > view.right || p.y < view.top || p.y > view.bottom) outside.push(`step ${i}: ${p.kind} at (${p.x}, ${p.y})`);
      }
    }
    expect(outside).toEqual([]);
  });

  it('caps cloud puffs at cloudMax and keeps them in the lower part of the view (a cloud sea)', () => {
    const { particles, settings } = make();
    const view = { ...VIEW };
    for (let i = 0; i < 300; i++) particles.update(1 / 60, view, { fireflies: 0, petals: 0, spores: 0, clouds: 1 }, 0.4);
    const clouds = particles.list.filter((p) => p.kind === 'clouds');
    expect(clouds.length).toBe(settings.cloudMax);
    const seaTop = view.bottom - (view.bottom - view.top) * settings.cloudBand;
    for (const p of clouds) expect(p.y).toBeGreaterThanOrEqual(seaTop);
  });

  it('drifts with the gust tilt', () => {
    const run = (tilt: number) => {
      const { particles } = make(5);
      particles.update(1 / 60, VIEW, { fireflies: 0, petals: 0, spores: 1, clouds: 0 }, 0);
      const x0 = particles.list.reduce((s, p) => s + p.x, 0);
      particles.update(0.5, VIEW, { fireflies: 0, petals: 0, spores: 1, clouds: 0 }, tilt);
      return particles.list.reduce((s, p) => s + p.x, 0) - x0;
    };
    expect(run(0.6)).toBeGreaterThan(run(0));
  });

  it('is the same for the same seed', () => {
    const a = make(7).particles;
    const b = make(7).particles;
    a.update(0.1, VIEW, DENSITY, 0.2);
    b.update(0.1, VIEW, DENSITY, 0.2);
    expect(a.list).toEqual(b.list);
  });

  it('removes particles when the density falls', () => {
    const { particles, settings } = make();
    particles.update(1 / 60, VIEW, { fireflies: 1, petals: 0, spores: 0, clouds: 0 }, 0);
    particles.update(1 / 60, VIEW, { fireflies: 0.25, petals: 0, spores: 0, clouds: 0 }, 0);
    expect(particles.list.length).toBe(Math.round(settings.maxPerKind * 0.25));
  });
});
