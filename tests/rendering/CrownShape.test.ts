import { describe, expect, it } from 'vitest';
import { createConfig, type ArchetypeId } from '../../src/config';
import { lerp } from '../../src/core/MathUtils';
import { crownStyle, FRINGE_GROW, growCrown, type Clump, type Crown } from '../../src/rendering/CrownShape';
import { difficultyAt } from '../../src/world/Difficulty';
import { generateTree, trunkAt, type TreeData } from '../../src/world/TreeGenerator';

const SPECIES: ArchetypeId[] = ['banyan', 'spiralFir', 'windHollow'];
const SEEDS = [1337, 1, 7, 42, 2024, 90210];

function treeOf(archetype: ArchetypeId, seed: number): TreeData {
  const { world, survival } = createConfig();
  return generateTree({ ...world, archetype, seed }, (a) => difficultyAt(a, 'classic', survival.difficulty).spacing);
}
const crownOf = (tree: TreeData): Crown => growCrown(tree, createConfig().render);
const lastBranch = (tree: TreeData) => Math.max(...tree.branches.map((b) => b.altitude));
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
/** How far the leaves reach. */
const box = (clumps: Clump[]) => ({
  left: Math.min(...clumps.map((c) => c.x - c.rx)),
  right: Math.max(...clumps.map((c) => c.x + c.rx)),
  top: Math.min(...clumps.map((c) => c.y - c.ry)),
  bottom: Math.max(...clumps.map((c) => c.y + c.ry)),
});

describe.each(SPECIES)('the crown of a %s', (id) => {
  it('draws the trunk out to a point above the last branch, and leaves the tree itself alone', () => {
    for (const seed of SEEDS) {
      const tree = treeOf(id, seed);
      const before = structuredClone(tree);
      const { trunk } = crownOf(tree);
      expect(tree).toEqual(before);
      const climbed = tree.trunk.filter((p) => p.altitude <= lastBranch(tree));
      expect(trunk.slice(0, climbed.length)).toEqual(climbed);
      for (let i = climbed.length; i < trunk.length; i++) {
        expect(trunk[i]!.altitude).toBeGreaterThan(trunk[i - 1]!.altitude);
        expect(trunk[i]!.y).toBe(tree.groundY - trunk[i]!.altitude);
        expect(trunk[i]!.halfWidth).toBeLessThanOrEqual(trunk[i - 1]!.halfWidth);
        // No kink: from one sample to the next it moves less aside than up.
        expect(Math.abs(trunk[i]!.x - trunk[i - 1]!.x)).toBeLessThan(trunk[i]!.altitude - trunk[i - 1]!.altitude);
      }
      expect(trunk.at(-1)!.halfWidth).toBeLessThan(3);
      expect(trunk.at(-1)!.altitude).toBeGreaterThan(lastBranch(tree) + 250);
    }
  });

  it('narrows in plain sight: where the leaves close over it, the trunk has lost a good part of its width', () => {
    for (const seed of SEEDS) {
      const tree = treeOf(id, seed);
      const crown = crownOf(tree);
      const last = lastBranch(tree);
      const over = crown.clumps.filter((c) => c.before && Math.abs(c.x - trunkAt(crown, tree.groundY - c.y).x) < c.rx * 0.5);
      const closed = tree.groundY - Math.max(...over.map((c) => c.y + c.ry * 0.8));
      expect(trunkAt(crown, closed).halfWidth / trunkAt(tree, last).halfWidth).toBeLessThan(0.65);
    }
  });

  it('keeps the leaves before the trunk clear of everything to stand on or to hook', () => {
    const { clearance } = createConfig().render.crown;
    for (const seed of SEEDS) {
      const tree = treeOf(id, seed);
      // The top edge of every branch, a point every few px, and the anchors.
      const edge = tree.branches.flatMap((b) => b.points.slice(1).flatMap((p, i) => {
        const [q, w, v] = [b.points[i]!, b.widths[i + 1]!, b.widths[i]!];
        return Array.from({ length: 41 }, (_, k) => k / 40).map((t) => ({ x: lerp(q.x, p.x, t), y: lerp(q.y - v / 2, p.y - w / 2, t) }));
      }));
      const holds = [...edge, ...tree.anchors];
      const before = crownOf(tree).clumps.filter((c) => c.before);
      expect(before.length).toBeGreaterThan(8);
      // As far as anything is drawn for them: behind leaves, unlike needles, lies a bigger dark copy.
      const grow = id === 'spiralFir' ? 1 : FRINGE_GROW;
      for (const c of before) {
        const under = Math.min(...holds.filter((p) => Math.abs(p.x - c.x) < c.rx * grow).map((p) => p.y));
        expect(under - (c.y + c.ry * grow)).toBeGreaterThanOrEqual(clearance - 1e-6);
      }
    }
  });

  it('is thick: dark leaves below, lit ones above, several over each other in its heart', () => {
    for (const seed of SEEDS) {
      const { clumps, heart } = crownOf(treeOf(id, seed));
      const of = (tone: Clump['tone']) => clumps.filter((c) => c.tone === tone);
      for (const tone of ['shade', 'body', 'lit'] as const) expect(of(tone).length).toBeGreaterThan(6);
      expect(mean(of('lit').map((c) => c.y))).toBeLessThan(mean(of('shade').map((c) => c.y)));
      expect(mean(of('lit').map((c) => c.light))).toBeGreaterThan(mean(of('shade').map((c) => c.light)));
      const over = clumps.filter((c) => ((heart.x - c.x) / c.rx) ** 2 + ((heart.y - c.y) / c.ry) ** 2 < 1);
      expect(over.length).toBeGreaterThanOrEqual(3);
      for (const c of clumps) expect(c.light).toBeGreaterThanOrEqual(0);
      for (const c of clumps) expect(c.light).toBeLessThanOrEqual(1);
    }
  });

  it('carries its leaves on boughs that leave the trunk and get thinner', () => {
    const { boughs, trunk } = crownOf(treeOf(id, 1337));
    expect(boughs.length).toBeGreaterThan(1);
    for (const { points, widths } of boughs) {
      const root = trunk.reduce((a, b) => (Math.abs(b.y - points[0]!.y) < Math.abs(a.y - points[0]!.y) ? b : a));
      expect(Math.abs(points[0]!.x - root.x)).toBeLessThanOrEqual(root.halfWidth + 1);
      for (let i = 1; i < widths.length; i++) expect(widths[i]!).toBeLessThanOrEqual(widths[i - 1]!);
    }
  });

  it('is the same for the same tree, and another for another', () => {
    expect(crownOf(treeOf(id, 7))).toEqual(crownOf(treeOf(id, 7)));
    expect(crownOf(treeOf(id, 7)).clumps).not.toEqual(crownOf(treeOf(id, 8)).clumps);
  });

  it('ends within the view of a climber on the last branch, whatever the seed', () => {
    const { lookAhead } = createConfig().world.camera;
    for (const seed of SEEDS) {
      const tree = treeOf(id, seed);
      const top = tree.groundY - box(crownOf(tree).clumps).top - lastBranch(tree);
      expect(top).toBeGreaterThan(300); // high over the climber
      expect(top).toBeLessThan(lookAhead + 1080 / 2); // on a full HD screen all of it
    }
  });
});

describe('the crowns next to each other', () => {
  const shapes = Object.fromEntries(SPECIES.map((id) => {
    const tree = treeOf(id, 1337);
    const crown = crownOf(tree);
    const { left, right, top, bottom } = box(crown.clumps);
    const root = crown.trunk.find((p) => p.altitude >= lastBranch(tree))!;
    return [id, { wide: (right - left) / (bottom - top), aside: ((left + right) / 2 - root.x) / (right - left) }];
  })) as Record<ArchetypeId, { wide: number; aside: number }>;

  it('have outlines of their own: a broad dome, a tall spire, a flag in the wind', () => {
    expect(shapes.banyan.wide).toBeGreaterThan(2);
    expect(shapes.spiralFir.wide).toBeLessThan(1);
    expect(Math.abs(shapes.banyan.aside)).toBeLessThan(0.1);
    expect(Math.abs(shapes.spiralFir.aside)).toBeLessThan(0.1);
    expect(Math.abs(shapes.windHollow.aside)).toBeGreaterThan(0.2);
  });

  it('have colours of their own: gold green, cold teal and coral, a long way apart on the wheel', () => {
    const { render } = createConfig();
    const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
    const warmth = (hex: string) => rgb(hex)[0] - rgb(hex)[2];
    const hue = (hex: string) => {
      const [r, g, b] = rgb(hex);
      return (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI;
    };
    const [banyan, fir, hollow] = SPECIES.map((id) => crownStyle(render, id)) as [ReturnType<typeof crownStyle>, ReturnType<typeof crownStyle>, ReturnType<typeof crownStyle>];
    for (const key of ['bodyColor', 'litColor', 'rimColor', 'lightColor'] as const) {
      expect(warmth(banyan[key])).toBeGreaterThan(40);
      expect(warmth(fir[key])).toBeLessThan(-15);
      expect(warmth(hollow[key])).toBeGreaterThan(5);
    }
    for (const [a, b] of [[banyan, fir], [fir, hollow], [hollow, banyan]] as const) {
      const apart = Math.abs(hue(a.bodyColor) - hue(b.bodyColor));
      expect(Math.min(apart, 360 - apart)).toBeGreaterThan(55);
    }
  });
});

describe('the spire of a fir', () => {
  it('comes to a point right under the tip of the trunk, however the trunk leans', () => {
    for (const seed of SEEDS) {
      const { clumps, apex } = crownOf(treeOf('spiralFir', seed));
      const last = clumps.filter((c) => c.tone === 'body').reduce((a, b) => (b.y - b.ry < a.y - a.ry ? b : a));
      expect(Math.abs(last.x - apex.x)).toBeLessThan(5);
      expect(last.y - last.ry).toBeGreaterThan(apex.y);
      expect(last.y - last.ry).toBeLessThan(apex.y + 40);
    }
  });
});

describe('growCrown with settings from the DevPanel', () => {
  it('gives a sound crown for every setting at its lowest', () => {
    const { render } = createConfig();
    for (const id of SPECIES) {
      const style = crownStyle(render, id) as unknown as Record<string, number | string>;
      for (const key of Object.keys(style)) if (typeof style[key] === 'number') style[key] = 0;
      const crown = growCrown(treeOf(id, 3), render);
      for (const c of crown.clumps) for (const v of [c.x, c.y, c.rx, c.ry, c.light]) expect(Number.isFinite(v)).toBe(true);
      for (const p of crown.trunk) expect(Number.isFinite(p.x) && p.halfWidth > 0).toBe(true);
    }
  });

  it('stays small with the sliders at the ends that make the most leaves', () => {
    const { render } = createConfig();
    for (const id of SPECIES) {
      Object.assign(crownStyle(render, id), { density: 2, clumpSize: 20, boughs: 20, spread: 1200, rise: 1000 });
      expect(growCrown(treeOf(id, 3), render).clumps.length).toBeLessThan(1000);
    }
  });

  it('has nothing to grow from without a trunk or branches, and says so', () => {
    const tree = treeOf('banyan', 1);
    expect(crownOf({ ...tree, branches: [], anchors: [] }).trunk.length).toBeGreaterThan(1);
    expect(crownOf({ ...tree, trunk: [] })).toMatchObject({ trunk: [], clumps: [], boughs: [] });
  });

  it('starts at the ground, not under it, on a tree lower than its crown', () => {
    const tree = treeOf('banyan', 1);
    const low = { ...tree, height: 100, trunk: tree.trunk.filter((p) => p.altitude <= 100), branches: [], anchors: [] };
    for (const p of crownOf(low).trunk) expect(p.altitude).toBeGreaterThanOrEqual(0);
  });
});
