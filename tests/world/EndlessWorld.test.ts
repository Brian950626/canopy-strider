import { describe, expect, it } from 'vitest';
import { createConfig, type GameConfig } from '../../src/config';
import {
  CHUNK_ID_STRIDE,
  EndlessStream,
  chunkArchetype,
  chunkBase,
  chunkIndexAt,
  chunkStormBand,
  chunkTop,
  classicAltitude,
  generateChunk,
  mergeChunks,
  speciesAt,
} from '../../src/world/EndlessWorld';
import { trunkAt, type TreeData } from '../../src/world/TreeGenerator';
import { climbRoute } from '../helpers/climbRoute';

function config(mutate?: (c: GameConfig) => void): GameConfig {
  const c = createConfig();
  mutate?.(c);
  return c;
}

/** Chunks 0..n-1 of a world, each joined to the one below. */
function chunks(c: GameConfig, n: number): TreeData[] {
  const out: TreeData[] = [];
  for (let k = 0; k < n; k++) out.push(generateChunk(c.world, k, out[k - 1] ?? null));
  return out;
}

const altitudeOf = (tree: TreeData, y: number) => tree.groundY - y;

describe('endless altitude cycle', () => {
  it('is the classic tree up to cycleTop, then repeats cycleFrom..cycleTop for ever', () => {
    const e = config().world.endless;
    const length = e.cycleTop - e.cycleFrom;
    expect(classicAltitude(0, e)).toBe(0);
    expect(classicAltitude(e.cycleTop - 1, e)).toBe(e.cycleTop - 1);
    expect(classicAltitude(e.cycleTop, e)).toBe(e.cycleFrom);
    expect(classicAltitude(e.cycleTop + 100, e)).toBe(e.cycleFrom + 100);
    expect(classicAltitude(e.cycleTop + 3 * length + 250, e)).toBeCloseTo(e.cycleFrom + 250, 6);
  });

  it('lays chunks end to end: chunk 0 is the classic climb, every later one a cycle long', () => {
    const e = config().world.endless;
    const length = e.cycleTop - e.cycleFrom;
    expect(chunkBase(0, e)).toBe(0);
    expect(chunkTop(0, e)).toBe(e.cycleTop);
    expect(chunkBase(1, e)).toBe(e.cycleTop);
    expect(chunkTop(3, e)).toBe(e.cycleTop + 3 * length);
    for (const a of [0, 100, e.cycleTop - 1, e.cycleTop, e.cycleTop + length * 2.5]) {
      const k = chunkIndexAt(a, e);
      expect(a).toBeGreaterThanOrEqual(chunkBase(k, e));
      expect(a).toBeLessThan(chunkTop(k, e));
    }
  });

  it('cycles the archetypes, starting from the configured one', () => {
    const { world } = config((c) => (c.world.archetype = 'spiralFir'));
    expect([0, 1, 2, 3].map((k) => chunkArchetype(k, world))).toEqual(['spiralFir', 'windHollow', 'banyan', 'spiralFir']);
  });

  it('maps the storm band into each chunk, where its copper blossoms grow', () => {
    const { world, weather } = config();
    const e = world.endless;
    expect(chunkStormBand(0, e, weather.storm)).toEqual({ fromAltitude: weather.storm.fromAltitude, toAltitude: weather.storm.toAltitude });
    const band = chunkStormBand(2, e, weather.storm);
    expect(classicAltitude(band.fromAltitude, e)).toBeCloseTo(weather.storm.fromAltitude, 6);
    expect(classicAltitude(band.toAltitude - 1, e)).toBeCloseTo(weather.storm.toAltitude - 1, 6);
    expect(band.fromAltitude).toBeGreaterThan(chunkBase(2, e));
  });
});

describe('speciesAt', () => {
  it("is the chunk's own species, crossfading over seamBlend at each seam", () => {
    const { world } = config(); // banyan first, then spiralFir
    const seam = chunkBase(1, world.endless);
    const half = world.endless.seamBlend / 2;
    expect(speciesAt(500, world)).toEqual([{ id: 'banyan', weight: 1 }]);
    expect(speciesAt(seam - half - 1, world)).toEqual([{ id: 'banyan', weight: 1 }]);
    expect(speciesAt(seam + half + 1, world)).toEqual([{ id: 'spiralFir', weight: 1 }]);
    const [below, above] = speciesAt(seam + half / 2, world);
    expect(below).toEqual({ id: 'banyan', weight: 0.25 });
    expect(above).toEqual({ id: 'spiralFir', weight: 0.75 });
  });

  it('switches hard when seamBlend is 0', () => {
    const { world } = config((c) => (c.world.endless.seamBlend = 0));
    const seam = chunkBase(1, world.endless);
    expect(speciesAt(seam - 0.1, world)).toEqual([{ id: 'banyan', weight: 1 }]);
    expect(speciesAt(seam, world)).toEqual([{ id: 'spiralFir', weight: 1 }]);
  });
});

describe('generateChunk', () => {
  it('chunk 0 is the classic tree from the swamp, with branches up to near its top', () => {
    const c = config();
    const [first] = chunks(c, 1);
    expect(first!.trunk[0]!.altitude).toBe(0);
    expect(first!.height).toBe(c.world.endless.cycleTop);
    const topBranch = Math.max(...first!.branches.map((b) => b.altitude));
    const spacing = c.world.archetypes[first!.archetype].branches.spacing;
    expect(topBranch).toBeGreaterThan(c.world.endless.cycleTop - c.world.endless.topMargin - 2 * spacing);
  });

  it('a later chunk spans its own base to top; only its seam bars reach below its base', () => {
    const c = config();
    const list = chunks(c, 3);
    const e = c.world.endless;
    for (const k of [1, 2]) {
      const tree = list[k]!;
      expect(tree.trunk[0]!.altitude).toBeCloseTo(chunkBase(k, e), 6);
      expect(tree.trunk.at(-1)!.altitude).toBeCloseTo(chunkTop(k, e), 6);
      expect(tree.height).toBeCloseTo(chunkTop(k, e), 6);
      for (const b of tree.branches) if (b.id % CHUNK_ID_STRIDE < 90000) expect(b.altitude).toBeGreaterThanOrEqual(chunkBase(k, e));
      for (const s of tree.trunk) expect(s.y).toBeCloseTo(tree.groundY - s.altitude, 6);
    }
  });

  it('joins each trunk to the one below without a jump in x or width', () => {
    const c = config();
    const list = chunks(c, 5);
    for (let k = 1; k < list.length; k++) {
      const below = list[k - 1]!.trunk.at(-1)!;
      const above = list[k]!.trunk[0]!;
      expect(above.x, `seam ${k} x`).toBeCloseTo(below.x, 6);
      expect(above.halfWidth, `seam ${k} width`).toBeCloseTo(below.halfWidth, 6);
    }
  });

  it('never drifts sideways: well above each seam the trunk is back on its own sway', () => {
    const c = config();
    const list = chunks(c, 12);
    const sway = Math.max(...Object.values(c.world.archetypes).map((a) => a.trunk.swayAmplitude + a.trunk.wobbleAmplitude));
    for (const tree of list) for (const s of tree.trunk) expect(Math.abs(s.x), `chunk at ${Math.round(s.altitude)}`).toBeLessThanOrEqual(2 * sway + 1);
  });

  it('gives every chunk its own id range, and its anchors point at its own branches', () => {
    const c = config();
    const list = chunks(c, 3);
    const branchIds = new Set<number>();
    const anchorIds = new Set<number>();
    list.forEach((tree, k) => {
      const own = new Set(tree.branches.map((b) => b.id));
      for (const b of tree.branches) {
        expect(b.id).toBeGreaterThanOrEqual(k * CHUNK_ID_STRIDE);
        expect(b.id).toBeLessThan((k + 1) * CHUNK_ID_STRIDE);
        expect(branchIds.has(b.id)).toBe(false);
        branchIds.add(b.id);
        for (const id of b.anchorIds) expect(tree.anchors.some((a) => a.id === id && a.branchId === b.id)).toBe(true);
      }
      for (const a of tree.anchors) {
        expect(anchorIds.has(a.id)).toBe(false);
        anchorIds.add(a.id);
        expect(own.has(a.branchId)).toBe(true);
      }
      for (const r of tree.decor.roots) expect(own.has(r.branchId)).toBe(true);
    });
  });

  it('keeps open gaps clear of the seam below and of the storm band', () => {
    const c = config();
    const e = c.world.endless;
    const list = chunks(c, 4);
    for (let k = 1; k < list.length; k++) {
      const storm = chunkStormBand(k, e, c.weather.storm);
      for (const g of list[k]!.terrain.gaps) {
        expect(g.from).toBeGreaterThanOrEqual(chunkBase(k, e) + e.gapMinAbove - 1e-6);
        expect(g.to).toBeLessThanOrEqual(storm.fromAltitude);
      }
    }
  });

  it('bridges every seam with crossbars across the trunk, never more than seamBarStep apart', () => {
    for (const archetype of ['banyan', 'spiralFir', 'windHollow'] as const) {
      const c = config((x) => (x.world.archetype = archetype));
      const e = c.world.endless;
      const list = chunks(c, 4);
      for (let k = 1; k < list.length; k++) {
        const seam = chunkBase(k, e);
        const own = list[k]!;
        const isBar = (id: number) => id % CHUNK_ID_STRIDE >= 90000;
        const bars = own.branches.filter((b) => isBar(b.id));
        expect(bars.length, `${archetype} seam ${k}`).toBeGreaterThanOrEqual(1);
        for (const bar of bars) {
          expect(bar.kind).toBe('crossbar');
          expect(bar.anchorIds).toHaveLength(4);
          const trunk = trunkAt(mergeChunks([list[k - 1]!, own]), bar.altitude);
          expect(bar.points[0]!.x).toBeLessThan(trunk.x - trunk.halfWidth);
          expect(bar.points.at(-1)!.x).toBeGreaterThan(trunk.x + trunk.halfWidth);
        }
        const alt = (a: { y: number }) => own.groundY - a.y;
        const lowRung = Math.max(...list[k - 1]!.anchors.map(alt));
        const highRung = Math.min(...own.anchors.filter((a) => !isBar(a.id)).map(alt));
        const steps = [lowRung, ...bars.map((b) => b.altitude).sort((p, q) => p - q), highRung];
        for (let i = 1; i < steps.length; i++) expect(steps[i]! - steps[i - 1]!, `${archetype} seam ${k}`).toBeLessThanOrEqual(e.seamBarStep + 1e-6);
        expect(Math.min(...bars.map((b) => b.altitude))).toBeLessThan(seam + e.seamBarStep);
      }
    }
  });

  it('spaces seam bars from the real rungs, several when the rhythms leave a tall band', () => {
    const c = config((x) => {
      x.world.endless.topMargin = 600; // the chunk below stops well short of its top
      x.world.endless.seamBarStep = 150;
    });
    const e = c.world.endless;
    const list = chunks(c, 3);
    for (let k = 1; k < list.length; k++) {
      const own = list[k]!;
      const isBar = (id: number) => id % CHUNK_ID_STRIDE >= 90000;
      const bars = own.branches.filter((b) => isBar(b.id)).map((b) => b.altitude);
      const alt = (a: { y: number }) => own.groundY - a.y;
      const lowRung = Math.max(...list[k - 1]!.anchors.map(alt));
      const highRung = Math.min(...own.anchors.filter((a) => !isBar(a.id)).map(alt));
      expect(bars.length, `seam ${k}`).toBeGreaterThan(2);
      const steps = [lowRung, ...bars, highRung];
      for (let i = 1; i < steps.length; i++) expect(steps[i]! - steps[i - 1]!).toBeGreaterThan(0); // bottom up, in order
      for (let i = 1; i < steps.length; i++) expect(steps[i]! - steps[i - 1]!).toBeLessThanOrEqual(e.seamBarStep + 1e-6);
    }
  });

  it('keeps a usable cycle whatever the DevPanel says: cycleFrom at or over cycleTop', () => {
    const c = config((x) => {
      x.world.endless.cycleFrom = 9000;
      x.world.endless.cycleTop = 2000;
    });
    const e = c.world.endless;
    expect(chunkTop(1, e) - chunkBase(1, e)).toBeGreaterThanOrEqual(1000);
    const list = chunks(c, 2);
    expect(list[1]!.branches.length).toBeGreaterThan(5);
    expect(list[1]!.trunk.length).toBeGreaterThan(5);
  });

  it('is deterministic for a world seed', () => {
    const a = chunks(config(), 3);
    const b = chunks(config(), 3);
    expect(a.map((t) => t.branches.map((x) => [x.id, x.altitude]))).toEqual(b.map((t) => t.branches.map((x) => [x.id, x.altitude])));
  });

  it('can be climbed across three seams from the swamp, every archetype order (5 seeds each)', () => {
    for (const archetype of ['banyan', 'spiralFir', 'windHollow'] as const) {
      for (let seed = 1; seed <= 5; seed++) {
        const c = config((x) => {
          x.world.archetype = archetype;
          x.world.seed = seed;
        });
        const merged = mergeChunks(chunks(c, 4));
        const { highest, top, reach } = climbRoute(merged, true);
        expect(highest, `${archetype} seed ${seed}: stuck at ${Math.round(highest)} of ${Math.round(top)}`).toBeGreaterThanOrEqual(top - reach);
      }
    }
  });
});

describe('mergeChunks', () => {
  it('joins the chunks into one world: trunk in order with no repeated seam sample, everything concatenated', () => {
    const c = config();
    const list = chunks(c, 3);
    const merged = mergeChunks(list);
    for (let i = 1; i < merged.trunk.length; i++) expect(merged.trunk[i]!.altitude).toBeGreaterThan(merged.trunk[i - 1]!.altitude);
    expect(merged.height).toBe(list.at(-1)!.height);
    expect(merged.branches).toHaveLength(list.reduce((n, t) => n + t.branches.length, 0));
    expect(merged.anchors).toHaveLength(list.reduce((n, t) => n + t.anchors.length, 0));
    expect(merged.terrain.updrafts).toHaveLength(list.reduce((n, t) => n + t.terrain.updrafts.length, 0));
    const seam = chunkBase(1, c.world.endless);
    expect(trunkAt(merged, seam + 10).x).toBeCloseTo(trunkAt(list[1]!, seam + 10).x, 6);
    expect(altitudeOf(merged, merged.trunk.at(-1)!.y)).toBeCloseTo(merged.height, 6);
  });
});

describe('EndlessStream', () => {
  function stream(mutate?: (c: GameConfig) => void) {
    const c = config(mutate);
    return { c, s: new EndlessStream(c.world, c.abilities.seeds, c.world.specialAnchors, c.weather.storm) };
  }

  it('starts with the classic chunk and the swamp as its floor', () => {
    const { s } = stream();
    expect(s.chunks.map((k) => k.index)).toEqual([0]);
    expect(s.floor).toBe(0);
    expect(s.hasSwamp).toBe(true);
  });

  it('loads the next chunk loadAhead before the top, and recycles one keepBelow under the best altitude', () => {
    const { c, s } = stream();
    const e = c.world.endless;
    expect(s.update(chunkTop(0, e) - e.loadAhead - 10)).toBe(false);
    expect(s.update(chunkTop(0, e) - e.loadAhead + 10)).toBe(true);
    expect(s.chunks.map((k) => k.index)).toEqual([0, 1]);
    // Climbed well into chunk 1: chunk 0 is recycled, the floor rises to chunk 1's base.
    expect(s.update(chunkTop(0, e) + e.keepBelow + 10)).toBe(true);
    expect(s.chunks[0]!.index).toBe(1);
    expect(s.floor).toBe(chunkBase(1, e));
    expect(s.hasSwamp).toBe(false);
    // Falling back down never brings a recycled chunk back.
    expect(s.update(chunkTop(0, e))).toBe(false);
    expect(s.chunks[0]!.index).toBe(1);
  });

  it('keeps a merged world, seeds and special anchors for exactly the loaded chunks', () => {
    const { c, s } = stream();
    const e = c.world.endless;
    s.update(chunkTop(1, e) - e.loadAhead + 10); // chunk 2 loads; chunk 0 is far enough below to go
    const loaded = s.chunks.map((k) => k.index);
    expect(loaded).toEqual([1, 2]);
    expect(s.world.height).toBe(chunkTop(2, e));
    const seedIds = new Set(s.seeds.map((x) => x.id));
    expect(seedIds.size).toBe(s.seeds.length);
    expect(s.seeds.length).toBe(2 * c.world.endless.seedsPerChunk);
    for (const spot of s.seeds) expect(spot.altitude).toBeLessThan(s.world.height);
    for (const k of [1, 2]) {
      const band = chunkStormBand(k, e, c.weather.storm);
      const rods = s.specials.filter((x) => x.kind === 'rod' && Math.floor(x.anchorId / CHUNK_ID_STRIDE) === k);
      expect(rods.length).toBe(c.world.specialAnchors.rodCount);
      for (const r of rods) {
        const altitude = s.world.groundY - r.y;
        expect(altitude).toBeGreaterThanOrEqual(band.fromAltitude);
        expect(altitude).toBeLessThanOrEqual(band.toAltitude);
      }
    }
  });

  it('counts every seed ever placed, also in recycled chunks', () => {
    const { c, s } = stream();
    const e = c.world.endless;
    s.update(chunkTop(0, e) - e.loadAhead + 10);
    s.update(chunkTop(0, e) + e.keepBelow + 10);
    expect(s.seedsPlaced).toBe(2 * e.seedsPerChunk);
    expect(s.seeds.length).toBe(e.seedsPerChunk);
  });

  it('loads at most a few chunks per update, so a teleport never stalls one step', () => {
    const { c, s } = stream();
    expect(s.update(200000)).toBe(true);
    // Chunks made in that one update, counted by the seeds they placed (recycling hides the chunks).
    expect(s.seedsPlaced / c.world.endless.seedsPerChunk).toBeLessThanOrEqual(1 + 2);
    for (let i = 0; i < 60; i++) s.update(200000);
    expect(s.world.height).toBeGreaterThanOrEqual(200000);
  });

  it('replant places the loaded chunks\' seeds and special anchors again from the current settings', () => {
    const { c, s } = stream();
    const before = s.seeds.length;
    c.world.endless.seedsPerChunk = 3;
    c.world.specialAnchors.rodCount = 0;
    s.replant();
    expect(s.seeds.length).toBe(3);
    expect(s.seeds.length).not.toBe(before);
    expect(s.specials.some((x) => x.kind === 'rod')).toBe(false);
  });

  it('reset starts over from chunk 0', () => {
    const { c, s } = stream();
    const e = c.world.endless;
    s.update(chunkTop(0, e) + e.keepBelow + 10);
    s.reset();
    expect(s.chunks.map((k) => k.index)).toEqual([0]);
    expect(s.seedsPlaced).toBe(e.seedsPerChunk);
  });
});
