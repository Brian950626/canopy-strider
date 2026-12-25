import type { Container, Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { BuffRenderer } from '../../src/rendering/BuffRenderer';
import { HazardRenderer, warnDashes } from '../../src/rendering/HazardRenderer';
import { PotionRenderer } from '../../src/rendering/PotionRenderer';
import { StreamRenderer, ribbonStrips, streamArrows } from '../../src/rendering/StreamRenderer';
import { placeStreams, streamAt } from '../../src/world/AirStreams';
import { buffIds } from '../../src/world/Buffs';
import type { HazardPhase, HazardState } from '../../src/world/Hazards';
import { generateTree } from '../../src/world/TreeGenerator';

const config = createConfig();
const VIEW = { left: -2000, right: 2000, top: -9500, bottom: 0 };
const streams = placeStreams(generateTree(config.world), config.survival.streams, 0, 9240, 5);
/** What a layer painted, as its fill and stroke colours. */
const drawn = (g: Graphics) => g.context.instructions.map((i) => i.data as { style: { color: number; alpha: number } }).map((d) => d.style);

describe('air stream arrows', () => {
  const s = config.render.streamView;

  it('lie in their stream, point the way it blows and move along it', () => {
    const stream = streams[0]!;
    const arrows = streamArrows(stream, 1.3, s);
    expect(arrows.length).toBeGreaterThan(12);
    for (const a of arrows) {
      if (a.alpha < 0.9) continue;
      const hit = streamAt([stream], a.x1, a.y1)!;
      expect(hit).not.toBeNull();
      const length = Math.hypot(a.x1 - a.x0, a.y1 - a.y0);
      expect(((a.x1 - a.x0) * hit.dirX + (a.y1 - a.y0) * hit.dirY) / length).toBeGreaterThan(0.95);
    }
    const rise = (time: number) => streamArrows(stream, time, s)[4]!.y1;
    expect(rise(1.31)).not.toBe(rise(1.3));
  });

  it('blow in a ribbon that is thickest in its middle and covers each place once', () => {
    const strips = ribbonStrips(4, 0.1).sort((a, b) => a.from - b.from);
    expect(strips[0]!.from).toBe(-1);
    expect(strips.at(-1)!.to).toBe(1);
    for (let i = 1; i < strips.length; i++) expect(strips[i]!.from).toBeCloseTo(strips[i - 1]!.to, 9);
    expect(strips.map((p) => p.alpha)).toEqual([0.1, 0.19, 0.271, 0.3439, 0.271, 0.19, 0.1].map((a) => expect.closeTo(a, 6)));
    expect(ribbonStrips(0, 0.1)).toEqual([]);
  });

  it('draw the ribbon again only when it changed', () => {
    const r = new StreamRenderer(s);
    const redrawn = (list: typeof streams, inside: number | null, view = VIEW) => {
      let count = 0;
      const clear = r.view.clear.bind(r.view);
      r.view.clear = () => (count++, clear());
      r.render(list, view, count, 0, inside);
      r.view.clear = clear;
      return count;
    };
    expect(redrawn(streams, null)).toBe(1);
    expect(redrawn([...streams], null)).toBe(0);
    expect(redrawn(streams, streams[0]!.id)).toBe(1);
    expect(redrawn(streams.map((stream) => ({ ...stream })), streams[0]!.id)).toBe(1); // another tree, same ids
    expect(redrawn(streams, null, { ...VIEW, top: 5000, bottom: 6000 })).toBe(1);
    expect(drawn(r.view)).toHaveLength(0);
  });

  it('stand out more the thicker the weather, and turn warm around the climber', () => {
    const strongest = (murk: number) => {
      const r = new StreamRenderer(s);
      r.render(streams, VIEW, 1, murk, null);
      return Math.max(...drawn(r.overView).map((d) => d.alpha));
    };
    expect(strongest(1)).toBeGreaterThan(strongest(0) + 0.2);
    const r = new StreamRenderer(s);
    r.render(streams, VIEW, 1, 0, streams[0]!.id);
    expect(drawn(r.overView).some((d) => d.color === Number.parseInt(s.activeColor.slice(1), 16))).toBe(true);
    r.render(streams, { ...VIEW, top: 5000, bottom: 6000 }, 1, 0, null);
    expect(drawn(r.overView)).toHaveLength(0);
  });
});

describe('buffs in the world', () => {
  it('shows each kind by its own sign until it is taken, and draws it again after a new style', () => {
    const view = new BuffRenderer(config.render.buffView, config.buffs.kinds);
    const spots = buffIds(config.buffs).map((kind, id) => ({ id, kind, x: id * 100, y: -500 }));
    const labels = () => (view.view.children as Container[]).map((c) => c.label).filter((l) => l !== 'buff-glow');
    view.render(spots, () => false, VIEW, 1);
    expect(labels()).toEqual(buffIds(config.buffs).map((id) => `buff-${id}`));
    view.render(spots, (id) => id === 0, VIEW, 1);
    expect(labels()).toHaveLength(spots.length - 1);
    // Another tree has other buffs under the same ids.
    view.render(spots.map((spot, i) => ({ ...spot, kind: spots[(i + 1) % spots.length]!.kind })), () => false, VIEW, 1);
    expect(labels().sort()).toEqual(buffIds(config.buffs).map((id) => `buff-${id}`).sort());
    expect((view.view.children as Container[]).find((c) => c.label === `buff-${spots[1]!.kind}`)!.x).toBe(spots[0]!.x);
    view.restyle();
    expect(labels()).toHaveLength(0);
    view.render(spots, () => false, VIEW, 1);
    expect(labels()).toHaveLength(spots.length);
  });
});

describe('healing potions in the world', () => {
  const spots = [{ id: 0, x: 0, y: -500 }, { id: 1, x: 300, y: -500 }, { id: 2, x: 0, y: 9000 }];
  const bottles = (r: PotionRenderer) => (r.view.children as Container[]).filter((c) => c.label === 'potion');

  it('shows every bottle in view until it is drunk, and draws it again after a new style', () => {
    const r = new PotionRenderer(config.render.potionView);
    r.render(spots, () => false, VIEW, 1);
    expect(bottles(r).map((b) => b.x)).toEqual([0, 300]); // the third is out of view
    r.render(spots, (id) => id === 0, VIEW, 1);
    expect(bottles(r).map((b) => b.x)).toEqual([300]);
    r.restyle();
    expect(bottles(r)).toHaveLength(0);
    r.render(spots, () => false, VIEW, 1);
    expect(bottles(r)).toHaveLength(2);
  });

  it('is another bottle on another tree, though it has the same id', () => {
    const r = new PotionRenderer(config.render.potionView);
    r.render(spots, () => false, VIEW, 1);
    r.render([{ id: 0, x: 77, y: -400 }], () => false, VIEW, 1);
    expect(bottles(r).map((b) => b.x)).toEqual([77]);
  });

  it('is as tall as its style says, so that it stands on its branch', () => {
    const r = new PotionRenderer(config.render.potionView);
    r.render([spots[0]!], () => false, VIEW, 0);
    const { minY, maxY } = bottles(r)[0]!.getLocalBounds();
    expect(maxY - minY).toBeGreaterThan(config.render.potionView.size * 0.8);
    expect(maxY - minY).toBeLessThan(config.render.potionView.size * 1.1);
    expect(maxY).toBeLessThan(config.survival.potions.hover); // not into the wood
  });
});

describe('hazards in the world', () => {
  const state = (kind: HazardState['spot']['kind'], phase: HazardPhase, time = 0): HazardState => ({ spot: { id: 3, kind, x: 0, y: -500, path: [], phase: 0 }, phase, time, x: 0, y: -500, dir: 1 });
  const painted = (states: HazardState[], strike: { x: number; progress: number; halfWidth: number } | null = null) => {
    const r = new HazardRenderer(config.render.hazardView, config.hazards);
    r.render(states, VIEW, 1, strike);
    return { under: drawn(r.view).length, over: drawn(r.overView).length };
  };

  it('draws every creature while it is about, and not while it is gone', () => {
    for (const kind of ['leech', 'beetle', 'hornet'] as const) {
      expect(painted([state(kind, 'active')]).under, kind).toBeGreaterThan(3);
      expect(painted([state(kind, 'gone')]), kind).toEqual({ under: 0, over: 0 });
    }
    expect(painted([state('leech', 'cling')])).toMatchObject({ under: 0 });
    expect(painted([state('leech', 'cling')]).over).toBeGreaterThan(3); // on the climber, over everything
  });

  it('warns of a rock and of lightning over the weather, before anything falls', () => {
    expect(painted([state('rockfall', 'active')])).toEqual({ under: 0, over: 0 });
    expect(painted([state('rockfall', 'warning', 0.5)])).toMatchObject({ under: 0 });
    expect(painted([state('rockfall', 'warning', 0.5)]).over).toBeGreaterThan(4);
    expect(painted([state('rockfall', 'falling')]).under).toBeGreaterThan(4);
    expect(painted([], { x: 50, progress: 0.5, halfWidth: 60 }).over).toBeGreaterThan(4);
  });

  it('marks the whole width that lightning hits', () => {
    const r = new HazardRenderer(config.render.hazardView, config.hazards);
    r.render([], VIEW, 1, { x: 500, progress: 0.5, halfWidth: 60 });
    const { minX, maxX } = r.overView.getLocalBounds();
    expect([minX, maxX]).toEqual([440, 560]);
  });

  it('runs its dashes down the line, never past its ends', () => {
    const s = config.render.hazardView;
    const a = warnDashes(-1000, -200, 0.1, s);
    expect(a.length).toBeGreaterThan(10);
    for (const [from, to] of a) {
      expect(from).toBeGreaterThanOrEqual(-1000);
      expect(to).toBeLessThanOrEqual(-200);
      expect(to).toBeGreaterThan(from);
    }
    const pitch = s.warnDash + s.warnGap;
    const moved = warnDashes(-1000, -200, 0.12, s)[3]![0] - a[3]![0];
    expect(((moved % pitch) + pitch) % pitch).toBeCloseTo(0.02 * s.warnSpeed, 6); // down, at warnSpeed
    expect(warnDashes(0, 100, 1, { warnDash: 0, warnGap: 0, warnSpeed: 0 })).toEqual([]);
  });
});
