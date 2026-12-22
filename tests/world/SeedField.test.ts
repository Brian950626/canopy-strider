import { describe, expect, it } from 'vitest';
import { createConfig, type ArchetypeId } from '../../src/config';
import { placeSeeds, SeedField, summitAltitude } from '../../src/world/SeedField';
import { generateTree, trunkAt, type Branch, type TreeData } from '../../src/world/TreeGenerator';

const ARCHETYPES = Object.keys(createConfig().world.archetypes) as ArchetypeId[];

function setup(seed = 1337, archetype: ArchetypeId = 'banyan') {
  const config = createConfig();
  config.world.archetype = archetype;
  const tree = generateTree({ ...config.world, seed });
  const settings = config.abilities.seeds;
  return { config, tree, settings, spots: placeSeeds(tree, settings, summitAltitude(tree, config.world.summit), seed, config.world.ground.halfWidth) };
}

/** Top surface of a branch below x, if the branch spans x. */
function topAt(branch: Branch, x: number): number | null {
  const pts = branch.points;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    if ((x - a.x) * (x - b.x) > 0) continue;
    const t = b.x === a.x ? 0 : (x - a.x) / (b.x - a.x);
    return a.y + (b.y - a.y) * t - (branch.widths[i - 1]! + (branch.widths[i]! - branch.widths[i - 1]!) * t) / 2;
  }
  return null;
}

const altitudeOf = (tree: TreeData, y: number) => tree.groundY - y;

describe.each(ARCHETYPES)('placeSeeds (%s)', (archetype) => {
  it('places the configured number of seeds, the same for the same seed', () => {
    const a = setup(1337, archetype);
    const b = setup(1337, archetype);
    expect(a.spots).toHaveLength(a.settings.count);
    expect(a.spots).toEqual(b.spots);
    expect(setup(42, archetype).spots).not.toEqual(a.spots);
  });

  it('spreads them over the whole climb with no long empty stretch', () => {
    for (const seed of [1337, 42, 7, 2026]) {
      const { tree, settings, spots, config } = setup(seed, archetype);
      const top = summitAltitude(tree, config.world.summit);
      const slice = (top - settings.minAltitude) / settings.count;
      const marks = [settings.minAltitude, ...spots.map((s) => s.altitude).sort((a, b) => a - b), top];
      for (let i = 1; i < marks.length; i++) expect(marks[i]! - marks[i - 1]!).toBeLessThan(2 * slice);
    }
  });

  it('floats perch seeds out of reach while standing but within a jump of a branch top', () => {
    const { tree, settings, spots, config } = setup(1337, archetype);
    const p = config.physics.player;
    const jump = (p.jumpSpeed * p.jumpSpeed) / (2 * p.gravity);
    const perches = spots.filter((s) => s.kind === 'perch');
    expect(perches.length).toBeGreaterThan(0);
    for (const s of perches) {
      const branch = tree.branches.find((b) => b.id === s.branchId)!;
      const top = topAt(branch, s.x)!;
      expect(top).not.toBeNull();
      const above = top - s.y;
      expect(above - p.height).toBeGreaterThan(settings.pickupRadius); // head does not touch it standing
      expect(above - p.height - jump).toBeLessThan(settings.pickupRadius); // a jump does
    }
  });

  it('never floats a perch seed over the trunk, where there is nothing to stand on', () => {
    for (const seed of [1337, 42, 7, 2026, 99, 31337]) {
      const { tree, spots, settings } = setup(seed, archetype);
      expect(settings.trunkClearance).toBeGreaterThanOrEqual(settings.pickupRadius);
      for (const s of spots.filter((x) => x.kind === 'perch')) {
        const branch = tree.branches.find((b) => b.id === s.branchId)!;
        const trunk = trunkAt(tree, branch.altitude);
        expect(Math.abs(s.x - trunk.x) - trunk.halfWidth).toBeGreaterThanOrEqual(settings.trunkClearance);
      }
    }
  });

  it('keeps a lift seed inside a short gap, and puts none up a column with no lift', () => {
    const config = createConfig();
    config.world.archetype = archetype;
    config.world.archetypes[archetype].terrain.gapHeight = 120; // shorter than twice the inset
    const short = generateTree(config.world);
    const summit = summitAltitude(short, config.world.summit);
    for (const s of placeSeeds(short, config.abilities.seeds, summit, 1337, config.world.ground.halfWidth).filter((x) => x.kind === 'lift')) {
      expect(short.terrain.gaps.some((g) => s.altitude >= g.from && s.altitude <= g.to)).toBe(true);
    }
    const calm = createConfig();
    calm.world.archetype = archetype;
    calm.world.archetypes[archetype].terrain.gapLiftStrength = 0;
    const still = generateTree(calm.world);
    const spots = placeSeeds(still, calm.abilities.seeds, summitAltitude(still, calm.world.summit), 1337, calm.world.ground.halfWidth);
    expect(spots.some((x) => x.kind === 'lift')).toBe(false);
  });

  it('never drops an air seed into the swamp, nor off a crossbar into a gap', () => {
    for (const seed of [1337, 42, 7, 2026, 99, 31337]) {
      const { tree, spots, settings } = setup(seed, archetype);
      for (const s of spots.filter((x) => x.kind === 'air')) {
        expect(s.y).toBeLessThanOrEqual(tree.groundY - settings.pickupRadius);
        expect(tree.branches[s.branchId]!.kind).not.toBe('crossbar');
      }
    }
  });

  it('puts the seed of a slice that falls in an open gap up its updraft (a reward for riding it)', () => {
    const { tree, spots, settings, config } = setup(1337, archetype);
    // A perch seed may float just over the launch deck at the gap's bottom edge.
    const overDeck = settings.hoverMax + config.world.archetypes[archetype].terrain.crossbarArch + 20;
    tree.terrain.gaps.forEach((g, i) => {
      const u = tree.terrain.updrafts[i]!;
      const inGap = spots.filter((s) => s.altitude > g.from + overDeck && s.altitude < g.to);
      expect(inGap.length, `gap ${i}`).toBeGreaterThan(0);
      for (const s of inGap) {
        expect(s.kind).toBe('lift');
        expect(s.branchId).toBe(-1);
        expect(Math.abs(s.x - u.x)).toBeLessThan(u.radius / 2); // in the strong core
      }
    });
  });

  it('puts air seeds out beyond a branch tip and never above it', () => {
    const { tree, spots, settings } = setup(1337, archetype);
    const airs = spots.filter((s) => s.kind === 'air');
    expect(airs.length).toBeGreaterThan(0);
    for (const s of airs) {
      const branch = tree.branches.find((b) => b.id === s.branchId)!;
      const tip = branch.points[branch.points.length - 1]!;
      const out = (s.x - tip.x) * branch.side;
      expect(out).toBeGreaterThanOrEqual(settings.airOffsetMin);
      expect(out).toBeLessThanOrEqual(settings.airOffsetMax);
      expect(s.y).toBeGreaterThan(tip.y);
      expect(altitudeOf(tree, s.y)).toBeCloseTo(s.altitude, 6);
    }
  });
});

describe.each(ARCHETYPES)('placeSeeds below the summit (%s)', (archetype) => {
  it('keeps every seed collectable before the climb ends at the summit', () => {
    for (const seed of [1337, 42, 7, 2026, 99, 31337]) {
      const { tree, spots, config } = setup(seed, archetype);
      const summit = summitAltitude(tree, config.world.summit);
      const p = config.physics.player;
      const jump = (p.jumpSpeed * p.jumpSpeed) / (2 * p.gravity);
      for (const s of spots) {
        expect(s.altitude).toBeLessThan(summit);
        if (s.kind !== 'perch') continue;
        const branch = tree.branches.find((b) => b.id === s.branchId)!;
        const standing = tree.groundY - topAt(branch, s.x)!;
        expect(standing + jump).toBeLessThan(summit); // the jump to it never crosses the finish line
      }
    }
  });
});

describe('placeSeeds near the summit and at slider extremes', () => {
  it('measures trunk clearance at the height the player stands, not where the branch starts', () => {
    for (const seed of [1337, 42, 7, 2026, 99, 31337]) {
      const { tree, spots, settings } = setup(seed);
      for (const s of spots.filter((x) => x.kind === 'perch')) {
        const branch = tree.branches.find((b) => b.id === s.branchId)!;
        const trunk = trunkAt(tree, tree.groundY - topAt(branch, s.x)!);
        expect(Math.abs(s.x - trunk.x) - trunk.halfWidth).toBeGreaterThanOrEqual(settings.trunkClearance);
      }
    }
  });

  it('uses the drop range in either order, allows zero, and stays in the world above the ground', () => {
    const config = createConfig();
    const tree = generateTree(config.world);
    const s = { ...config.abilities.seeds, perchShare: 0, airDropMin: 0, airDropMax: 0, airOffsetMin: 9000, airOffsetMax: 9000 };
    const summit = summitAltitude(tree, config.world.summit);
    // Air seeds only: a lift seed rides a gap's updraft and has no branch tip to drop from.
    for (const spot of placeSeeds(tree, s, summit, 1, config.world.ground.halfWidth).filter((x) => x.kind === 'air')) {
      const branch = tree.branches.find((b) => b.id === spot.branchId)!;
      expect(spot.y).toBeCloseTo(branch.points[branch.points.length - 1]!.y, 6); // drop 0
      expect(Math.abs(spot.x)).toBeLessThanOrEqual(config.world.ground.halfWidth);
    }
    const flipped = { ...config.abilities.seeds, perchShare: 0, airDropMin: 200, airDropMax: 50 };
    const drops = placeSeeds(tree, flipped, summit, 1, config.world.ground.halfWidth).filter((x) => x.kind === 'air').map((spot) => {
      const branch = tree.branches.find((b) => b.id === spot.branchId)!;
      return spot.y - branch.points[branch.points.length - 1]!.y;
    });
    for (const d of drops) {
      expect(d).toBeGreaterThanOrEqual(50);
      expect(d).toBeLessThanOrEqual(200);
    }
    expect(new Set(drops.map((d) => Math.round(d))).size).toBeGreaterThan(1);
  });

  it('still spreads seeds when minAltitude is above the summit', () => {
    const config = createConfig();
    const tree = generateTree(config.world);
    const summit = summitAltitude(tree, config.world.summit);
    const spots = placeSeeds(tree, { ...config.abilities.seeds, minAltitude: summit + 500 }, summit, 1, config.world.ground.halfWidth);
    expect(new Set(spots.map((s) => s.branchId)).size).toBeGreaterThan(1);
    for (const s of spots) expect(s.altitude).toBeLessThan(summit);
  });
});

describe('summitAltitude', () => {
  it('stays above the start even with a large negative offset', () => {
    const { tree } = setup();
    expect(summitAltitude(tree, { offset: -100000 })).toBeGreaterThan(0);
  });

  it('is the highest branch altitude plus the configured offset', () => {
    const { tree, config } = setup();
    const top = Math.max(...tree.branches.map((b) => b.altitude));
    expect(summitAltitude(tree, { offset: 0 })).toBe(top);
    expect(summitAltitude(tree, { offset: -50 })).toBe(top - 50);
    expect(summitAltitude(tree, config.world.summit)).toBeLessThanOrEqual(tree.height);
  });
});

describe('SeedField', () => {
  const spots = [
    { id: 0, x: 0, y: -100, altitude: 100, kind: 'perch' as const, branchId: 0 },
    { id: 1, x: 500, y: -300, altitude: 300, kind: 'air' as const, branchId: 1 },
  ];

  it('collects a seed the player box touches, only once', () => {
    const field = new SeedField(spots, { pickupRadius: 18 });
    expect(field.collect({ left: -13, right: 13, top: -150, bottom: -104 }).map((s) => s.id)).toEqual([0]);
    expect(field.collect({ left: -13, right: 13, top: -150, bottom: -104 })).toEqual([]);
    expect(field.collected).toBe(1);
    expect(field.isCollected(0)).toBe(true);
  });

  it('misses a seed just out of reach', () => {
    const field = new SeedField(spots, { pickupRadius: 18 });
    expect(field.collect({ left: -13, right: 13, top: -60, bottom: -14 })).toEqual([]); // 22 px below it
  });

  it('collects along a fast sweep that skips past the seed in one step', () => {
    const field = new SeedField(spots, { pickupRadius: 18 });
    // The box moved from x 440 to x 560 in one step: the union of both boxes covers the seed.
    const box = SeedField.sweep({ x: 440, y: -300 }, { x: 560, y: -300 }, 26, 46);
    expect(field.collect(box).map((s) => s.id)).toEqual([1]);
  });

  it('reset() puts every seed back', () => {
    const field = new SeedField(spots, { pickupRadius: 18 });
    field.collect({ left: -1000, right: 1000, top: -1000, bottom: 1000 });
    field.reset();
    expect(field.collected).toBe(0);
    expect(field.remaining).toHaveLength(2);
  });
});

describe('SeedField.setSpots (endless chunks streaming in and out)', () => {
  it('swaps the spots in place, keeping what was collected, even seeds no longer in the list', () => {
    const a = { id: 1, x: 0, y: 0, altitude: 0, kind: 'perch' as const, branchId: 0 };
    const b = { id: 100001, x: 500, y: -500, altitude: 500, kind: 'perch' as const, branchId: 100000 };
    const field = new SeedField([a], { pickupRadius: 10 });
    expect(field.take(1)).toBe(true);
    field.setSpots([b]); // a's chunk was recycled, b's loaded
    expect(field.collected).toBe(1);
    expect(field.isCollected(1)).toBe(true);
    expect(field.spots).toEqual([b]);
    expect(field.remaining).toEqual([b]);
    expect(field.collect({ left: 495, right: 505, top: -505, bottom: -495 })).toEqual([b]);
    expect(field.collected).toBe(2);
  });
});
