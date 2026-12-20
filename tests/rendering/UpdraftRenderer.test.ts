import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { UpdraftRenderer, updraftWisps, type Wisp } from '../../src/rendering/UpdraftRenderer';

const UPDRAFT = { x: 500, baseAltitude: 2000, height: 1600, radius: 300, strength: 650, steady: true };
const settings = () => createConfig().render.updraftView;

describe('updraftWisps', () => {
  it('draws rising dashes inside the column only', () => {
    const s = settings();
    const out: Wisp[] = [];
    updraftWisps(UPDRAFT, 0, 1.3, s, out);
    expect(out.length).toBeGreaterThan(5);
    for (const w of out) {
      for (const [x, y] of [[w.x0, w.y0], [w.x1, w.y1]] as const) {
        expect(Math.abs(x - UPDRAFT.x)).toBeLessThanOrEqual(UPDRAFT.radius);
        expect(-y).toBeGreaterThanOrEqual(UPDRAFT.baseAltitude);
        expect(-y).toBeLessThanOrEqual(UPDRAFT.baseAltitude + UPDRAFT.height);
      }
      expect(w.y1).toBeLessThan(w.y0); // each dash points up
      expect(w.alpha).toBeGreaterThan(0);
      expect(w.alpha).toBeLessThanOrEqual(s.alpha);
    }
  });

  it('moves the dashes up as time passes', () => {
    const s = settings();
    const at = (time: number) => {
      const out: Wisp[] = [];
      updraftWisps(UPDRAFT, 0, time, s, out);
      return out[0]!.y0;
    };
    expect(at(0.05)).toBeLessThan(at(0)); // up is -y
  });

  it('draws nothing for a column with no lift or a zero dash length', () => {
    expect(updraftWisps({ ...UPDRAFT, strength: 0 }, 0, 1, settings(), [])).toHaveLength(0);
    expect(updraftWisps(UPDRAFT, 0, 1, { ...settings(), dashLength: 0 }, [])).toHaveLength(0);
  });

  it('reuses its output array', () => {
    const out: Wisp[] = [];
    updraftWisps(UPDRAFT, 0, 0, settings(), out);
    const first = out[0];
    const n = out.length;
    updraftWisps(UPDRAFT, 0, 0, settings(), out);
    expect(out[0]).toBe(first);
    expect(out).toHaveLength(n);
  });
});

describe('UpdraftRenderer', () => {
  const view = { left: -2000, right: 2000, top: -4000, bottom: 0 };

  it('draws the updrafts in view, and nothing without any', () => {
    const r = new UpdraftRenderer(settings());
    r.render([], 0, view, 1);
    expect(r.view.bounds.width).toBe(0);
    r.render([UPDRAFT], 0, view, 1);
    expect(r.view.bounds.width).toBeGreaterThan(0);
    r.render([UPDRAFT], 0, { left: 3000, right: 5000, top: -4000, bottom: 0 }, 1); // out of view
    expect(r.view.bounds.width).toBe(0);
  });
});
