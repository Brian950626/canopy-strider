import { describe, expect, it } from 'vitest';
import { createConfig, type ArchetypeId, type WorldConfig } from '../../src/config';
import { InputManager } from '../../src/core/InputManager';
import { PlayerEntity } from '../../src/entities/player/PlayerEntity';
import { CollisionSystem } from '../../src/physics/CollisionSystem';
import { WindField } from '../../src/physics/WindField';
import { archetypeOf, generateTree, nextArchetype, trunkAt, type TreeData } from '../../src/world/TreeGenerator';
import { climbRoute } from '../helpers/climbRoute';

const ARCHETYPES = Object.keys(createConfig().world.archetypes) as ArchetypeId[];

function worldConfig(mutate?: (cfg: WorldConfig) => void, archetype?: ArchetypeId): WorldConfig {
  const cfg = createConfig().world;
  if (archetype) cfg.archetype = archetype;
  mutate?.(cfg);
  return cfg;
}

const altitudeOf = (tree: TreeData, y: number) => tree.groundY - y;
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(xs.length, 1);

describe('archetypes', () => {
  it('offers the three tree archetypes, each about 9500 px tall', () => {
    expect(ARCHETYPES).toEqual(['banyan', 'spiralFir', 'windHollow']);
    for (const id of ARCHETYPES) {
      const tree = generateTree(worldConfig(undefined, id));
      expect(tree.archetype).toBe(id);
      expect(tree.height).toBeGreaterThanOrEqual(9000);
      expect(tree.height).toBeLessThanOrEqual(10000);
    }
  });

  it('falls back to the first archetype for an unknown id', () => {
    const cfg = worldConfig((c) => ((c as { archetype: string }).archetype = 'nope'));
    expect(archetypeOf(cfg)).toBe(cfg.archetypes.banyan);
    expect(generateTree(cfg).archetype).toBe('banyan');
  });

  it('keeps every open gap below the storm band, where a glider in it has no cover from lightning', () => {
    const config = createConfig();
    for (const id of ARCHETYPES) {
      const { trunk, terrain } = config.world.archetypes[id];
      expect(Math.max(terrain.gapFrom, terrain.gapTo) * trunk.height, id).toBeLessThanOrEqual(config.weather.storm.fromAltitude);
    }
  });

  it('cycles to the next archetype and wraps around', () => {
    const cfg = worldConfig();
    const seen = [cfg.archetype];
    for (let i = 0; i < ARCHETYPES.length; i++) seen.push(nextArchetype(cfg, seen.at(-1)!));
    expect(seen).toEqual(['banyan', 'spiralFir', 'windHollow', 'banyan']);
  });
});

describe.each(ARCHETYPES)('generateTree (%s)', (id) => {
  const make = (mutate?: (cfg: WorldConfig) => void) => worldConfig(mutate, id);

  it('is deterministic for a given seed', () => {
    expect(generateTree(make())).toEqual(generateTree(make()));
  });

  it('produces a different tree for a different seed', () => {
    const a = generateTree(make((c) => (c.seed = 1)));
    const b = generateTree(make((c) => (c.seed = 2)));
    expect(a.trunk.map((s) => s.x)).not.toEqual(b.trunk.map((s) => s.x));
  });

  describe('trunk', () => {
    const cfg = make();
    const { trunk: t } = archetypeOf(cfg);
    const tree = generateTree(cfg);

    it('spans from the ground to the configured height', () => {
      expect(tree.trunk[0]?.altitude).toBe(0);
      expect(tree.trunk.at(-1)?.altitude).toBe(t.height);
      for (const s of tree.trunk) expect(s.y).toBeCloseTo(cfg.groundY - s.altitude, 9);
    });

    it('is sampled at the configured spacing, ascending', () => {
      for (let i = 1; i < tree.trunk.length; i++) {
        const gap = tree.trunk[i]!.altitude - tree.trunk[i - 1]!.altitude;
        expect(gap).toBeGreaterThan(0);
        expect(gap).toBeLessThanOrEqual(t.sampleSpacing + 1e-9);
      }
    });

    it('is rooted at x = 0', () => {
      expect(tree.trunk[0]?.x).toBeCloseTo(0, 9);
    });

    it('tapers: half-width never grows with altitude and ends at the top width', () => {
      for (let i = 1; i < tree.trunk.length; i++) {
        expect(tree.trunk[i]!.halfWidth).toBeLessThanOrEqual(tree.trunk[i - 1]!.halfWidth + 1e-9);
      }
      expect(tree.trunk[0]!.halfWidth).toBeCloseTo(t.baseHalfWidth + t.rootFlare, 6);
      expect(tree.trunk.at(-1)!.halfWidth).toBeCloseTo(t.topHalfWidth, 0);
    });

    it('sways no further than the combined sway and wobble amplitudes', () => {
      const limit = 2 * (t.swayAmplitude + t.wobbleAmplitude);
      for (const s of tree.trunk) expect(Math.abs(s.x)).toBeLessThanOrEqual(limit + 1e-9);
    });
  });

  describe('branches and anchors', () => {
    it('places branches between startAltitude and height - topMargin, ascending', () => {
      const cfg = make();
      const { trunk, branches } = archetypeOf(cfg);
      const tree = generateTree(cfg);
      expect(tree.branches.length).toBeGreaterThan(0);
      let last = -Infinity;
      for (const b of tree.branches) {
        expect(b.altitude).toBeGreaterThanOrEqual(branches.startAltitude);
        expect(b.altitude).toBeLessThanOrEqual(trunk.height - branches.topMargin);
        expect(b.altitude).toBeGreaterThanOrEqual(last);
        last = b.altitude;
      }
    });

    it('spawns roughly one branch per side spacing on each side', () => {
      const cfg = make();
      const { trunk, branches: b } = archetypeOf(cfg);
      const tree = generateTree(cfg);
      const gapSpan = tree.terrain.gaps.reduce((s, g) => s + (g.to - g.from), 0);
      const span = trunk.height - b.topMargin - b.startAltitude - gapSpan;
      for (const [side, scale] of [[-1, b.leftSpacingScale], [1, b.rightSpacingScale]] as const) {
        const expected = span / (b.spacing * scale);
        const count = tree.branches.filter((x) => x.side === side && x.kind !== 'crossbar').length;
        expect(count, `side ${side}`).toBeGreaterThan(expected * 0.7);
        expect(count, `side ${side}`).toBeLessThan(expected * 1.4);
      }
    });

    it('roots every branch inside the trunk and keeps every tip clear of it (10 seeds)', () => {
      for (let seed = 1; seed <= 10; seed++) {
        const cfg = make((c) => (c.seed = seed));
        const tree = generateTree(cfg);
        for (const b of tree.branches.filter((x) => x.kind !== 'crossbar')) {
          const base = b.points[0]!;
          const tip = b.points.at(-1)!;
          const atBase = trunkAt(tree, altitudeOf(tree, base.y));
          expect(Math.abs(base.x - atBase.x)).toBeLessThanOrEqual(atBase.halfWidth);
          const atTip = trunkAt(tree, altitudeOf(tree, tip.y));
          const clearance = b.side * (tip.x - atTip.x) - atTip.halfWidth;
          expect(clearance, `seed ${seed} branch ${b.id}`).toBeGreaterThanOrEqual(archetypeOf(cfg).branches.minTipClearance - 3);
        }
      }
    });

    it('grows limbs outward and upward from their base, and droops outward and down', () => {
      const tree = generateTree(make());
      for (const b of tree.branches.filter((x) => x.kind !== 'crossbar')) {
        const base = b.points[0]!;
        const tip = b.points.at(-1)!;
        expect(Math.sign(tip.x - base.x)).toBe(b.side);
        if (b.kind === 'limb') expect(tip.y).toBeLessThanOrEqual(base.y);
        else expect(tip.y).toBeGreaterThan(base.y);
      }
    });

    it('tapers branch width from base to tip', () => {
      const cfg = make();
      const tree = generateTree(cfg);
      for (const b of tree.branches.filter((x) => x.kind !== 'crossbar')) {
        expect(b.widths).toHaveLength(b.points.length);
        expect(b.widths[0]).toBeCloseTo(archetypeOf(cfg).branches.baseThickness, 6);
        expect(b.widths.at(-1)).toBeCloseTo(archetypeOf(cfg).branches.tipThickness, 6);
      }
    });

    it('gives every branch a tip anchor anchorReach past its tip, and only long branches a mid anchor', () => {
      const cfg = make();
      const { branches: s } = archetypeOf(cfg);
      const tree = generateTree(cfg);
      const byId = new Map(tree.anchors.map((a) => [a.id, a]));
      expect(byId.size).toBe(tree.anchors.length);
      for (const b of tree.branches.filter((x) => x.kind !== 'crossbar')) {
        const anchors = b.anchorIds.map((aid) => byId.get(aid)!);
        for (const a of anchors) expect(a.branchId).toBe(b.id);
        const tip = anchors.find((a) => a.kind === 'tip');
        expect(tip).toBeDefined();
        const end = b.points.at(-1)!;
        expect(Math.hypot(tip!.x - end.x, tip!.y - end.y)).toBeCloseTo(s.anchorReach, 6);
        expect(Math.sign(tip!.x - end.x || b.side)).toBe(b.side); // beyond the tip, never back over it
        const mid = anchors.find((a) => a.kind === 'mid');
        if (mid) expect(b.length).toBeGreaterThanOrEqual(s.midAnchorMinLength);
      }
    });

    it('keeps mid anchors clear of the trunk too, even with a low midAnchorT (10 seeds)', () => {
      for (let seed = 1; seed <= 10; seed++) {
        const cfg = make((c) => {
          c.seed = seed;
          archetypeOf(c).branches.midAnchorT = 0.1;
        });
        const tree = generateTree(cfg);
        // Crossbars cross the trunk front on purpose: only side limbs keep their anchors clear of it.
        for (const a of tree.anchors.filter((x) => x.kind === 'mid' && tree.branches[x.branchId]!.kind !== 'crossbar')) {
          const atMid = trunkAt(tree, altitudeOf(tree, a.y));
          const side = tree.branches[a.branchId]!.side;
          expect(side * (a.x - atMid.x) - atMid.halfWidth, `seed ${seed} anchor ${a.id}`).toBeGreaterThanOrEqual(
            archetypeOf(cfg).branches.minTipClearance - 3,
          );
        }
      }
    });
  });

  it('has a route from the swamp to the top anchors, gliding up the gap updrafts (100 seeds)', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const tree = generateTree(make((c) => (c.seed = seed)));
      const { highest, top, reach } = climbRoute(tree, true);
      expect(highest, `seed ${seed}: stuck at ${Math.round(highest)} of ${Math.round(top)}`).toBeGreaterThanOrEqual(top - reach);
    }
  });

  // Standing, jumping or hanging still, that is: a well pumped swing does fly the real player across.
  it('leaves no hook across the first gap for a climber without momentum or a glider', () => {
    const tree = generateTree(make());
    const first = tree.terrain.gaps[0];
    if (!first) return; // an archetype with no gaps
    expect(climbRoute(tree, false).highest).toBeLessThan(first.to);
  });

  describe('terrain', () => {
    const cfg = make();
    const t = archetypeOf(cfg).terrain;
    const tree = generateTree(cfg);
    const fade = createConfig().physics.wind.thermalEdgeFade;

    it('cuts the configured open gaps inside their band, apart from each other', () => {
      expect(tree.terrain.gaps).toHaveLength(t.gapCount);
      let last = -Infinity;
      for (const g of tree.terrain.gaps) {
        expect(g.to - g.from).toBeCloseTo(t.gapHeight, 6);
        expect(g.from).toBeGreaterThanOrEqual(t.gapFrom * tree.height - 1e-6);
        expect(g.to).toBeLessThanOrEqual(t.gapTo * tree.height + 1e-6);
        expect(g.from).toBeGreaterThan(last);
        last = g.to;
      }
    });

    it('leaves nothing to stand on or hook inside a gap but the decks at its edges', () => {
      for (const g of tree.terrain.gaps) {
        for (const b of tree.branches) {
          if (b.kind === 'crossbar' && (Math.abs(b.altitude - g.from) < 1 || Math.abs(b.altitude - g.to) < 1)) continue;
          for (const p of b.points) {
            const alt = altitudeOf(tree, p.y);
            expect(alt > g.from && alt < g.to, `branch ${b.id} at ${Math.round(alt)} in gap ${g.from}-${g.to}`).toBe(false);
          }
        }
        for (const a of tree.anchors) {
          const alt = altitudeOf(tree, a.y);
          expect(alt > g.from + t.crossbarArch && alt < g.to, `anchor ${a.id}`).toBe(false);
        }
      }
    });

    it('lays a crossbar deck at the bottom and top edge of each gap, reaching past both sides of the trunk', () => {
      // The ledges at the hollows are short bars of their own.
      const ledge = (b: (typeof tree.branches)[number]) => t.ledgeCount > 0 && b.length <= 2 * (trunkAt(tree, b.altitude).halfWidth + t.ledgeReach) + 1;
      const decks = tree.branches.filter((b) => b.kind === 'crossbar' && !ledge(b));
      expect(decks.length).toBeGreaterThanOrEqual(2 * t.gapCount + t.crossbarCount * 0.5);
      for (const g of tree.terrain.gaps) {
        for (const edge of [g.from, g.to]) expect(decks.some((d) => Math.abs(d.altitude - edge) < 1), `deck at ${edge}`).toBe(true);
      }
      const world = new CollisionSystem(tree, createConfig().world.ground);
      for (const d of decks) {
        const at = trunkAt(tree, d.altitude);
        const xs = d.points.map((p) => p.x);
        expect(Math.min(...xs)).toBeLessThan(at.x - at.halfWidth - t.crossbarReach * 0.5);
        expect(Math.max(...xs)).toBeGreaterThan(at.x + at.halfWidth + t.crossbarReach * 0.5);
        expect(world.surfaceY(d.id, at.x), `deck ${d.id} walkable over the trunk`).not.toBeNull();
        expect(d.anchorIds.length).toBeGreaterThanOrEqual(2);
      }
    });

    it('raises an updraft through every gap, its faded ends outside the gap', () => {
      expect(tree.terrain.updrafts).toHaveLength(t.gapCount);
      tree.terrain.gaps.forEach((g, i) => {
        const u = tree.terrain.updrafts[i]!;
        expect(u.baseAltitude + fade * u.height).toBeLessThanOrEqual(g.from);
        expect(u.baseAltitude + u.height - fade * u.height).toBeGreaterThanOrEqual(g.to);
        expect(u.strength).toBe(t.gapLiftStrength);
        expect(u.steady).toBe(true); // no pulse or swirl: a mandatory gap must always be rideable
        expect(Math.abs(u.x - trunkAt(tree, (g.from + g.to) / 2).x)).toBeCloseTo(t.gapLiftOffset, 0);
      });
    });

    it('droops a little under droopChance of its limbs (20 seeds), never into the swamp', () => {
      // A share over many seeds: one tree may have none, or twice as many, by chance alone.
      let droops = 0;
      let limbs = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const each = generateTree(make((c) => (c.seed = seed)));
        for (const b of each.branches.filter((x) => x.kind !== 'crossbar')) {
          limbs++;
          if (b.kind !== 'droop') continue;
          droops++;
          for (const p of b.points) expect(p.y).toBeLessThanOrEqual(each.groundY);
        }
      }
      // Never two in a row: a little under droopChance, never over it (none at all at 0).
      if (t.droopChance === 0) expect(droops).toBe(0);
      else expect(droops / limbs).toBeGreaterThan(t.droopChance * 0.6);
      expect(droops / limbs).toBeLessThanOrEqual(t.droopChance + 0.03);
      const none = generateTree(make((c) => (archetypeOf(c).terrain.droopChance = 0)));
      expect(none.branches.some((b) => b.kind === 'droop')).toBe(false);
    });

    it('never droops two side limbs in a row, so one side always keeps its rung (10 seeds)', () => {
      for (let seed = 1; seed <= 10; seed++) {
        const side = generateTree(make((c) => (c.seed = seed))).branches.filter((b) => b.kind !== 'crossbar');
        for (let i = 1; i < side.length; i++) {
          expect(side[i]!.kind === 'droop' && side[i - 1]!.kind === 'droop', `seed ${seed} branch ${side[i]!.id}`).toBe(false);
        }
      }
    });

    it('keeps gaps inside the branch band and no bar inside another gap, even at slider extremes', () => {
      for (const extreme of [
        (tt: WorldConfig['archetypes']['banyan']['terrain']) => Object.assign(tt, { gapFrom: 0, gapTo: 1 }),
        (tt: WorldConfig['archetypes']['banyan']['terrain']) => Object.assign(tt, { gapFrom: 0.8, gapTo: 0.2 }), // swapped
        (tt: WorldConfig['archetypes']['banyan']['terrain']) => Object.assign(tt, { gapCount: 6, gapHeight: 700, gapApproachDrop: 800, crossbarCount: 12 }),
        (tt: WorldConfig['archetypes']['banyan']['terrain']) => Object.assign(tt, { crossbarReach: 0, crossbarArch: 200, gapHeight: 300 }),
      ]) {
        const cfg = make((c) => extreme(archetypeOf(c).terrain));
        const { branches: b, trunk: tr } = archetypeOf(cfg);
        const each = generateTree(cfg);
        for (const g of each.terrain.gaps) {
          expect(g.from).toBeGreaterThanOrEqual(b.startAltitude);
          expect(g.to).toBeLessThanOrEqual(tr.height - b.topMargin);
          for (const bar of each.branches.filter((x) => x.kind === 'crossbar')) {
            const ownEdge = Math.abs(bar.altitude - g.from) < 1 || Math.abs(bar.altitude - g.to) < 1;
            if (ownEdge) continue;
            for (const p of bar.points) {
              const alt = altitudeOf(each, p.y);
              expect(alt > g.from && alt < g.to, `bar ${bar.id} at ${Math.round(alt)} in ${Math.round(g.from)}-${Math.round(g.to)}`).toBe(false);
            }
          }
        }
      }
    });

    it('never droops the top limb of a side, where the summit is measured', () => {
      const tree = generateTree(make((c) => (archetypeOf(c).terrain.droopChance = 1)));
      for (const side of [-1, 1] as const) {
        const limbs = tree.branches.filter((x) => x.side === side && x.kind !== 'crossbar');
        expect(limbs.at(-1)!.kind, `side ${side}`).toBe('limb');
      }
    });

    it('never droops the lowest droopAfter limbs that grow on a side (20 seeds)', () => {
      for (const droopAfter of [1, 2]) {
        for (let seed = 1; seed <= 20; seed++) {
          // Gaps from the swamp up take out some of the lowest limbs: the next ones count instead.
          const tree = generateTree(make((c) => ((c.seed = seed), Object.assign(archetypeOf(c).terrain, { droopChance: 1, droopAfter, gapFrom: 0 }))));
          for (const side of [-1, 1] as const) {
            const lowest = tree.branches.filter((x) => x.side === side && x.kind !== 'crossbar').slice(0, droopAfter);
            expect(lowest.map((b) => b.kind), `seed ${seed} side ${side}`).toEqual(Array(droopAfter).fill('limb'));
          }
          expect(tree.branches.some((b) => b.kind === 'droop')).toBe(true); // the rest still do
        }
      }
    });

    it('can turn every terrain feature off', () => {
      const flat = generateTree(
        make((c) => {
          const tt = archetypeOf(c).terrain;
          tt.gapCount = 0;
          tt.crossbarCount = 0;
          tt.droopChance = 0;
          tt.ledgeCount = 0;
          tt.rootHolds = 0;
        }),
      );
      expect(flat.anchors.some((a) => a.kind === 'root')).toBe(false);
      expect(flat.terrain.gaps).toEqual([]);
      expect(flat.terrain.updrafts).toEqual([]);
      expect(flat.branches.every((b) => b.kind === 'limb')).toBe(true);
    });
  });

  describe('robustness against DevPanel edits', () => {
    it('handles swapped min/max length and angle', () => {
      const tree = generateTree(
        make((c) => {
          const b = archetypeOf(c).branches;
          b.minLength = 400;
          b.maxLength = 150;
          b.minAngleDeg = 40;
          b.maxAngleDeg = 5;
        }),
      );
      expect(tree.branches.length).toBeGreaterThan(0);
    });

    it('terminates with a tiny spacing and sample spacing', () => {
      const tree = generateTree(
        make((c) => {
          const a = archetypeOf(c);
          a.branches.spacing = 0;
          a.branches.leftSpacingScale = 0;
          a.branches.spacingJitter = 5;
          a.trunk.sampleSpacing = 0;
        }),
      );
      expect(tree.branches.length).toBeLessThan(2000);
      expect(tree.trunk.length).toBeLessThan(10_000);
    });

    it('drops branches whose tips cannot clear the trunk instead of burying them', () => {
      const cfg = make((c) => {
        const b = archetypeOf(c).branches;
        b.minLength = 20;
        b.maxLength = 20;
        b.topLengthScale = 0.1;
        b.embedRatio = 0;
        b.minAngleDeg = 80;
        b.maxAngleDeg = 80;
      });
      const tree = generateTree(cfg);
      for (const b of tree.branches) {
        const tip = b.points.at(-1)!;
        const atTip = trunkAt(tree, altitudeOf(tree, tip.y));
        expect(b.side * (tip.x - atTip.x) - atTip.halfWidth).toBeGreaterThanOrEqual(archetypeOf(cfg).branches.minTipClearance - 3);
      }
    });

    it('never lets a drooping branch, or an anchor past it, dip below the swamp surface', () => {
      const tree = generateTree(
        make((c) => {
          const b = archetypeOf(c).branches;
          b.startAltitude = 0;
          b.minAngleDeg = -30;
          b.maxAngleDeg = -30;
          b.curvature = 0.6;
        }),
      );
      for (const b of tree.branches) for (const p of b.points) expect(p.y).toBeLessThanOrEqual(tree.groundY);
      for (const a of tree.anchors) expect(a.y).toBeLessThanOrEqual(tree.groundY);
    });

    it('keeps branch ids, anchor ids and anchor branchIds consistent after dropping branches', () => {
      const tree = generateTree(make((c) => (archetypeOf(c).branches.startAltitude = 0)));
      tree.branches.forEach((b, i) => expect(b.id).toBe(i));
      tree.anchors.forEach((a, i) => {
        expect(a.id).toBe(i);
        expect(tree.branches[a.branchId]?.anchorIds).toContain(a.id);
      });
    });

    it('produces no branches, anchors or decor when the trunk is too short for them', () => {
      const tree = generateTree(make((c) => (archetypeOf(c).trunk.height = 300)));
      expect(tree.branches).toEqual([]);
      expect(tree.anchors).toEqual([]);
      expect(tree.decor.roots).toEqual([]);
      expect(tree.decor.canopy).toEqual([]);
    });
  });
});

describe('archetype traits', () => {
  const trees = Object.fromEntries(ARCHETYPES.map((id) => [id, generateTree(worldConfig(undefined, id))])) as Record<ArchetypeId, TreeData>;
  const widthOf = (t: TreeData) => mean(t.trunk.map((s) => s.halfWidth));
  const limbsOf = (t: TreeData) => t.branches.filter((b) => b.kind === 'limb'); // traits of the plain limbs
  const lengthOf = (t: TreeData) => mean(limbsOf(t).map((b) => b.length));
  const riseOf = (t: TreeData) =>
    mean(limbsOf(t).map((b) => Math.abs(b.points.at(-1)!.y - b.points[0]!.y) / Math.abs(b.points.at(-1)!.x - b.points[0]!.x)));
  const swingOf = (t: TreeData) => Math.max(...t.trunk.map((s) => s.x)) - Math.min(...t.trunk.map((s) => s.x));

  it('A banyan: the thickest trunk and the longest, flattest branches', () => {
    const { banyan, spiralFir, windHollow } = trees;
    expect(widthOf(banyan)).toBeGreaterThan(widthOf(windHollow));
    expect(widthOf(windHollow)).toBeGreaterThan(widthOf(spiralFir));
    expect(lengthOf(banyan)).toBeGreaterThan(lengthOf(windHollow));
    expect(lengthOf(banyan)).toBeGreaterThan(lengthOf(spiralFir) * 2);
    expect(riseOf(banyan)).toBeLessThan(riseOf(spiralFir));
    expect(riseOf(banyan)).toBeLessThan(riseOf(windHollow));
  });

  it('A banyan: aerial roots hang under its long branches and canopy clumps sit above them, in two layers', () => {
    const tree = trees.banyan;
    expect(tree.decor.roots.length).toBeGreaterThan(20);
    for (const r of tree.decor.roots) {
      const b = tree.branches[r.branchId]!;
      const xs = b.points.map((p) => p.x);
      expect(r.x).toBeGreaterThanOrEqual(Math.min(...xs));
      expect(r.x).toBeLessThanOrEqual(Math.max(...xs));
      expect(r.length).toBeGreaterThan(0);
    }
    expect(new Set(tree.decor.canopy.map((c) => c.layer))).toEqual(new Set([0, 1]));
    for (const c of tree.decor.canopy) {
      const b = tree.branches[c.branchId]!;
      expect(c.y).toBeLessThan(Math.max(...b.points.map((p) => p.y))); // above the branch
    }
    expect(tree.decor.tiers).toEqual([]);
    expect(tree.decor.hollows).toEqual([]);
  });

  it('B spiral fir: a thin trunk swinging in a wide S, short branches strictly alternating sides', () => {
    const { banyan, spiralFir } = trees;
    expect(swingOf(spiralFir)).toBeGreaterThan(swingOf(banyan) * 2);
    const sideBranches = spiralFir.branches.filter((b) => b.kind !== 'crossbar');
    let flips = 0;
    for (let i = 1; i < sideBranches.length; i++) if (sideBranches[i]!.side !== sideBranches[i - 1]!.side) flips++;
    expect(flips / (sideBranches.length - 1)).toBeGreaterThan(0.85);
  });

  it('B spiral fir: anchors far past its short branch tips (wide-span swings) and needle tiers up the trunk', () => {
    const tree = trees.spiralFir;
    const reach = createConfig().world.archetypes.spiralFir.branches.anchorReach;
    expect(reach).toBeGreaterThan(100);
    expect(tree.anchors.filter((a) => tree.branches[a.branchId]!.kind !== 'crossbar').every((a) => a.kind === 'tip')).toBe(true);
    expect(tree.decor.tiers.length).toBeGreaterThan(10);
    for (const t of tree.decor.tiers) {
      expect(t.height).toBeGreaterThan(0);
      expect(t.halfWidth).toBeGreaterThan(0);
      expect(Math.abs(t.x - trunkAt(tree, altitudeOf(tree, t.y)).x)).toBeLessThan(t.halfWidth);
    }
    expect(tree.decor.roots).toEqual([]);
    expect(tree.decor.hollows).toEqual([]);
  });

  it('B spiral fir: leaves its open gaps clear of needle tiers, so they read as open', () => {
    const tree = trees.spiralFir;
    expect(tree.terrain.gaps.length).toBeGreaterThan(0);
    for (const t of tree.decor.tiers) {
      const centre = altitudeOf(tree, t.y) + t.height / 2;
      expect(tree.terrain.gaps.some((g) => centre > g.from && centre < g.to)).toBe(false);
    }
  });

  it('C wind hollow: a dense short side and a sparse long side', () => {
    const tree = trees.windHollow;
    const left = tree.branches.filter((b) => b.side === -1 && b.kind !== 'crossbar');
    const right = tree.branches.filter((b) => b.side === 1 && b.kind !== 'crossbar');
    expect(left.length).toBeGreaterThan(right.length * 1.8);
    expect(mean(right.map((b) => b.length))).toBeGreaterThan(mean(left.map((b) => b.length)) * 1.5);
  });

  it('C wind hollow: hollows inside the mid trunk, and no other decor', () => {
    const cfg = worldConfig(undefined, 'windHollow');
    const d = archetypeOf(cfg).decor;
    const tree = trees.windHollow;
    expect(tree.decor.hollows).toHaveLength(d.hollowCount);
    for (const h of tree.decor.hollows) {
      const alt = altitudeOf(tree, h.y);
      expect(alt).toBeGreaterThanOrEqual(d.hollowFrom * tree.height);
      expect(alt).toBeLessThanOrEqual(d.hollowTo * tree.height);
      const at = trunkAt(tree, alt);
      expect(Math.abs(h.x - at.x) + h.rx).toBeLessThanOrEqual(at.halfWidth + 1e-6);
    }
    expect(tree.decor.roots).toEqual([]);
    expect(tree.decor.canopy).toEqual([]);
    expect(tree.decor.tiers).toEqual([]);
  });

  it('skips hollows with no width or no height instead of drawing empty ones', () => {
    for (const key of ['hollowWidth', 'hollowHeight'] as const) {
      const tree = generateTree(worldConfig((c) => (archetypeOf(c).decor[key] = 0), 'windHollow'));
      expect(tree.decor.hollows, key).toEqual([]);
    }
  });

  it('never moves branches or anchors when only the decor settings change', () => {
    for (const id of ARCHETYPES) {
      const plain = generateTree(worldConfig(undefined, id));
      const decorated = generateTree(
        worldConfig((c) => {
          const d = archetypeOf(c).decor;
          d.rootsPerBranch = 9;
          d.tierSpacing = 200;
          d.tierHeight = 300;
          d.hollowCount = 7;
          d.canopyRadius = 0.5;
        }, id),
      );
      expect(decorated.branches, id).toEqual(plain.branches);
      expect(decorated.anchors, id).toEqual(plain.anchors);
    }
  });

  it('only C wind hollow has its bark tinted silver', () => {
    expect(trees.windHollow.decor.barkTint).toBeGreaterThan(0.3);
    expect(trees.banyan.decor.barkTint).toBe(0);
    expect(trees.spiralFir.decor.barkTint).toBe(0);
  });
});

describe('trunkAt', () => {
  const tree = generateTree(worldConfig());

  it('returns the exact sample at a sample altitude', () => {
    const s = tree.trunk[10]!;
    const at = trunkAt(tree, s.altitude);
    expect(at.x).toBeCloseTo(s.x, 9);
    expect(at.halfWidth).toBeCloseTo(s.halfWidth, 9);
  });

  it('interpolates linearly between samples', () => {
    const a = tree.trunk[10]!;
    const b = tree.trunk[11]!;
    const at = trunkAt(tree, (a.altitude + b.altitude) / 2);
    expect(at.x).toBeCloseTo((a.x + b.x) / 2, 9);
    expect(at.halfWidth).toBeCloseTo((a.halfWidth + b.halfWidth) / 2, 9);
  });

  it('clamps below the ground and above the top', () => {
    expect(trunkAt(tree, -500).x).toBeCloseTo(tree.trunk[0]!.x, 9);
    expect(trunkAt(tree, 1e9).halfWidth).toBeCloseTo(tree.trunk.at(-1)!.halfWidth, 9);
  });
});

describe.each(ARCHETYPES)('the first limbs (%s)', (id) => {
  // A droop down there hid the way up: nothing worth hooking on screen for a climber in the swamp.
  it('rise on both sides (100 seeds)', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const { branches } = generateTree(worldConfig((c) => (c.seed = seed), id));
      for (const side of [-1, 1] as const) {
        expect(branches.find((b) => b.side === side && b.kind !== 'crossbar')!.kind, `seed ${seed} side ${side}`).toBe('limb');
      }
    }
  });
});

describe('the route search keeps up with the real player', () => {
  const DT = 1 / 60;

  // Firs that may droop from the lowest limb on (droopAfter 0): the next anchor up is out of reach for
  // a climber standing in the swamp, but not for one that jumps. A search without the jump called them stuck.
  it.each([15, 36, 39])('spiral fir seed %i: climbs at least as high as one jump and one hook', (seed) => {
    const config = createConfig();
    config.world.archetype = 'spiralFir';
    config.world.seed = seed;
    config.world.archetypes.spiralFir.terrain.droopAfter = 0;
    const tree = generateTree(config.world);
    const { player: size, grapple } = config.physics;
    const standingReach = grapple.maxRange + size.height / 2;
    const over = tree.anchors.filter((a) => altitudeOf(tree, a.y) > standingReach).sort((p, q) => q.y - p.y)[0]!;

    const { glide, dash, energy } = config.abilities;
    const world = new CollisionSystem(tree, config.world.ground);
    const player = new PlayerEntity({ ...config.physics, glide, dash, energy }, world, tree.anchors);
    const input = new InputManager(config.physics.input);
    const step = () => {
      input.beginStep(DT);
      player.update(DT, input, over);
    };
    player.spawn(over.x, tree.groundY);
    input.press('jump');
    for (let t = 0; t < size.jumpSpeed / size.gravity; t += DT) step(); // to the top of the jump
    input.press('grapple');
    step();
    expect(player.anchor?.id).toBe(over.id);

    expect(climbRoute(tree, true).highest).toBeGreaterThanOrEqual(altitudeOf(tree, over.y));
  });
});

describe('gap updrafts carry a steering glider', () => {
  const DT = 1 / 60;

  it.each(ARCHETYPES)('%s: from just over the launch deck to above the gap', (id) => {
    const config = createConfig();
    config.world.archetype = id;
    const tree = generateTree(config.world);
    const gap = tree.terrain.gaps[0];
    const u = tree.terrain.updrafts[0];
    if (!gap || !u) return;
    // Live wind: the gusts stay on; the gap's own column is steady (no pulse, no swirl).
    const wind = new WindField(config.physics.wind, 1, {
      groundY: tree.groundY,
      topAltitude: tree.height,
      trunkX: (a) => trunkAt(tree, a).x,
      updrafts: tree.terrain.updrafts,
    });
    const { glide, dash, energy } = config.abilities;
    const world = new CollisionSystem(tree, config.world.ground);
    const player = new PlayerEntity({ ...config.physics, glide, dash, energy }, world, tree.anchors, { wind });
    const input = new InputManager(config.physics.input);
    player.spawn(u.x, tree.groundY - (gap.from + 60));
    input.press('jump');
    let best = 0;
    let held: 'left' | 'right' | null = null;
    for (let i = 0; i < 8 / DT; i++) {
      const want = player.body.pos.x > u.x ? 'left' : 'right'; // keep circling back to the core
      if (held !== want) {
        if (held) input.release(held);
        input.press(want);
        held = want;
      }
      input.beginStep(DT);
      player.update(DT, input, { x: 0, y: 0 });
      best = Math.max(best, tree.groundY - player.feetY);
    }
    expect(best).toBeGreaterThan(gap.to);
  });
});
