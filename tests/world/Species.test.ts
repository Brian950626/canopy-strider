import { describe, expect, it } from 'vitest';
import { createConfig, type ArchetypeId } from '../../src/config';
import { WindField } from '../../src/physics/WindField';
import { difficultyAt } from '../../src/world/Difficulty';
import { generateChunk } from '../../src/world/EndlessWorld';
import { generateTree, trunkAt, type SpacingAt, type TreeData } from '../../src/world/TreeGenerator';
import { climbRoute } from '../helpers/climbRoute';

const SPECIES: ArchetypeId[] = ['banyan', 'spiralFir', 'windHollow'];

function grow(species: ArchetypeId, seed = 1337, spacingAt?: SpacingAt): TreeData {
  const { world } = createConfig();
  world.archetype = species;
  world.seed = seed;
  return generateTree(world, spacingAt);
}
const tiers: SpacingAt = (a) => difficultyAt(a, 'classic', createConfig().survival.difficulty).spacing;
const altitudeOf = (tree: TreeData, y: number) => tree.groundY - y;

describe('each species climbs in its own way', () => {
  it('banyan: roots under its long branches are a second row of holds, drawn as roots', () => {
    const tree = grow('banyan');
    const roots = tree.anchors.filter((a) => a.kind === 'root');
    expect(roots.length).toBeGreaterThan(15);
    for (const a of roots) {
      const branch = tree.branches[a.branchId]!;
      const above = Math.min(...branch.points.map((p) => p.y));
      expect(a.y - above).toBeGreaterThan(100);
      expect(branch.anchorIds).toContain(a.id);
      expect(tree.decor.roots.some((r) => r.branchId === a.branchId && r.x === a.x && Math.abs(r.y + r.length - a.y) < 1e-6)).toBe(true);
      expect(tree.terrain.gaps.some((g) => altitudeOf(tree, a.y) > g.from && altitudeOf(tree, a.y) < g.to)).toBe(false);
    }
    for (const other of ['spiralFir', 'windHollow'] as const) expect(grow(other).anchors.some((a) => a.kind === 'root')).toBe(false);
  });

  it('spiral fir: branches are long on one side while they are short on the other, in turns up the trunk', () => {
    const { helixPitch } = createConfig().world.archetypes.spiralFir.branches;
    let [ahead, behind] = [0, 0];
    for (let seed = 1; seed <= 20; seed++) {
      for (const b of grow('spiralFir', seed).branches) {
        if (b.kind === 'crossbar') continue;
        const wave = b.side * Math.sin((2 * Math.PI * b.altitude) / helixPitch) * (1 / Math.max(1 - 0.3 * (b.altitude / 9500), 0.1));
        if (wave > 0.7) ahead += b.length / 1000;
        if (wave < -0.7) behind += b.length / 1000;
      }
    }
    expect(ahead).toBeGreaterThan(behind * 1.4);
  });

  it('wind hollow: a ledge at the foot of its hollows, never in a gap, and wind across the trunk', () => {
    const tree = grow('windHollow');
    const ledges = tree.branches.filter((b) => b.kind === 'crossbar' && b.length < 2 * (trunkAt(tree, b.altitude).halfWidth + 160));
    expect(ledges.length).toBeGreaterThanOrEqual(2);
    for (const l of ledges) {
      expect(tree.terrain.gaps.some((g) => l.altitude > g.from && l.altitude < g.to)).toBe(false);
      const over = tree.decor.hollows.find((h) => Math.abs(altitudeOf(tree, h.y) - h.ry * 0.9 - l.altitude) < 1);
      expect(over, `a hollow over the ledge at ${l.altitude}`).toBeDefined();
    }
    const { archetypes } = createConfig().world;
    expect(archetypes.windHollow.terrain.crosswind).toBeGreaterThan(80);
    expect(archetypes.banyan.terrain.crosswind + archetypes.spiralFir.terrain.crosswind).toBe(0);
  });
});

describe('branch spacing by difficulty', () => {
  it('leaves the tree as it was at a factor of 1', () => {
    for (const id of SPECIES) expect(grow(id, 7, () => 1).branches.length).toBe(grow(id, 7).branches.length);
  });

  it('sets branches further apart high up, in both modes', () => {
    for (const id of SPECIES) {
      const count = (t: TreeData) => t.branches.filter((b) => b.kind !== 'crossbar' && b.altitude > 6500).length;
      expect(count(grow(id, 3, tiers)), id).toBeLessThan(count(grow(id, 3)));
    }
    const { world } = createConfig();
    const limbs = (t: TreeData) => t.branches.filter((b) => b.kind !== 'crossbar').length;
    expect(limbs(generateChunk(world, 1, null, () => 1.22))).toBeLessThan(limbs(generateChunk(world, 1, null)));
  });

  it.each(SPECIES)('still leaves an easy way up every tree: %s (60 seeds, the classic tiers and the hardest endless spacing)', (id) => {
    const hardest = createConfig().survival.difficulty.endless.spacing.max;
    const stuck: string[] = [];
    for (let seed = 1; seed <= 60; seed++) {
      for (const [name, at] of [['tiers', tiers], ['endless', (a: number) => (a < 3200 ? 1 : hardest)]] as const) {
        const { highest, top, reach } = climbRoute(grow(id, seed, at), true);
        if (highest < top - reach) stuck.push(`${name} seed ${seed} at ${Math.round(highest)}`);
      }
    }
    expect(stuck).toEqual([]);
  }, 20000);
});

describe('wind by altitude', () => {
  it('scales the gusts and adds a steady breeze where the layout says so', () => {
    const { wind } = createConfig().physics;
    const layout = { groundY: 0, topAltitude: 0, trunkX: () => 0 };
    const plain = new WindField(wind, 5, layout).sample(300, -2000, 4);
    const strong = new WindField(wind, 5, { ...layout, gustAt: () => 2 }).sample(300, -2000, 4);
    expect(strong.x).toBeCloseTo(plain.x * 2, 6);
    expect(strong.y).toBeCloseTo(plain.y * 2, 6);
    expect(new WindField(wind, 5, { ...layout, breezeAt: (a) => a / 100 }).sample(300, -2000, 4).x).toBeCloseTo(plain.x + 20, 6);
  });
});
