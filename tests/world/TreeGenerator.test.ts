import { describe, expect, it } from 'vitest';
import { createConfig, type ArchetypeId, type WorldConfig } from '../../src/config';
import { archetypeOf, generateTree, nextArchetype, trunkAt, type TreeData } from '../../src/world/TreeGenerator';

const ARCHETYPES = Object.keys(createConfig().world.archetypes) as ArchetypeId[];

function worldConfig(mutate?: (cfg: WorldConfig) => void, archetype?: ArchetypeId): WorldConfig {
  const cfg = createConfig().world;
  if (archetype) cfg.archetype = archetype;
  mutate?.(cfg);
  return cfg;
}

const altitudeOf = (tree: TreeData, y: number) => tree.groundY - y;
/** The route test only counts anchors this much closer than the grapple's full range. */
const ROUTE_MARGIN = 60;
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
      const span = trunk.height - b.topMargin - b.startAltitude;
      for (const [side, scale] of [[-1, b.leftSpacingScale], [1, b.rightSpacingScale]] as const) {
        const expected = span / (b.spacing * scale);
        const count = tree.branches.filter((x) => x.side === side).length;
        expect(count, `side ${side}`).toBeGreaterThan(expected * 0.7);
        expect(count, `side ${side}`).toBeLessThan(expected * 1.4);
      }
    });

    it('roots every branch inside the trunk and keeps every tip clear of it (10 seeds)', () => {
      for (let seed = 1; seed <= 10; seed++) {
        const cfg = make((c) => (c.seed = seed));
        const tree = generateTree(cfg);
        for (const b of tree.branches) {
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

    it('grows branches outward and upward from their base', () => {
      const tree = generateTree(make());
      for (const b of tree.branches) {
        const base = b.points[0]!;
        const tip = b.points.at(-1)!;
        expect(Math.sign(tip.x - base.x)).toBe(b.side);
        expect(tip.y).toBeLessThanOrEqual(base.y);
      }
    });

    it('tapers branch width from base to tip', () => {
      const cfg = make();
      const tree = generateTree(cfg);
      for (const b of tree.branches) {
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
      for (const b of tree.branches) {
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
        for (const a of tree.anchors.filter((x) => x.kind === 'mid')) {
          const atMid = trunkAt(tree, altitudeOf(tree, a.y));
          const side = tree.branches[a.branchId]!.side;
          expect(side * (a.x - atMid.x) - atMid.halfWidth, `seed ${seed} anchor ${a.id}`).toBeGreaterThanOrEqual(
            archetypeOf(cfg).branches.minTipClearance - 3,
          );
        }
      }
    });
  });

  it('has a grapple route from the swamp to the top anchors (10 seeds)', () => {
    // Conservative: grapple only within maxRange minus a margin, from where the player hangs
    // reeled all the way in (swing.minLength under an anchor) or stands on the branch of an
    // anchor it reached (swung up onto it), body centre half a height over the top.
    const { grapple, player, swing } = createConfig().physics;
    const reach = grapple.maxRange - ROUTE_MARGIN;
    for (let seed = 1; seed <= 10; seed++) {
      const tree = generateTree(make((c) => (c.seed = seed)));
      const alt = (a: { y: number }) => altitudeOf(tree, a.y);
      const top = Math.max(...tree.anchors.map(alt));
      // From the swamp, walk under any anchor low enough to hook.
      const reached = new Set(tree.anchors.filter((a) => alt(a) - player.height / 2 <= reach).map((a) => a.id));
      const queue = [...reached];
      const hookFrom = (from: { x: number; y: number }) => {
        for (const b of tree.anchors) {
          if (reached.has(b.id) || b.y >= from.y || Math.hypot(b.x - from.x, b.y - from.y) > reach) continue;
          reached.add(b.id);
          queue.push(b.id);
        }
      };
      while (queue.length > 0) {
        const a = tree.anchors[queue.pop()!]!;
        hookFrom({ x: a.x, y: a.y + swing.minLength });
        for (const p of tree.branches[a.branchId]!.points) hookFrom({ x: p.x, y: p.y - player.height / 2 });
      }
      const highest = Math.max(...[...reached].map((id) => alt(tree.anchors[id]!)));
      expect(highest, `seed ${seed}: stuck at ${Math.round(highest)} of ${Math.round(top)}`).toBeGreaterThanOrEqual(top - reach);
    }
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
  const lengthOf = (t: TreeData) => mean(t.branches.map((b) => b.length));
  const riseOf = (t: TreeData) =>
    mean(t.branches.map((b) => Math.abs(b.points.at(-1)!.y - b.points[0]!.y) / Math.abs(b.points.at(-1)!.x - b.points[0]!.x)));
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
    let flips = 0;
    for (let i = 1; i < spiralFir.branches.length; i++) if (spiralFir.branches[i]!.side !== spiralFir.branches[i - 1]!.side) flips++;
    expect(flips / (spiralFir.branches.length - 1)).toBeGreaterThan(0.85);
  });

  it('B spiral fir: anchors far past its short branch tips (wide-span swings) and needle tiers up the trunk', () => {
    const tree = trees.spiralFir;
    const reach = createConfig().world.archetypes.spiralFir.branches.anchorReach;
    expect(reach).toBeGreaterThan(100);
    expect(tree.anchors.every((a) => a.kind === 'tip')).toBe(true);
    expect(tree.decor.tiers.length).toBeGreaterThan(10);
    for (const t of tree.decor.tiers) {
      expect(t.height).toBeGreaterThan(0);
      expect(t.halfWidth).toBeGreaterThan(0);
      expect(Math.abs(t.x - trunkAt(tree, altitudeOf(tree, t.y)).x)).toBeLessThan(t.halfWidth);
    }
    expect(tree.decor.roots).toEqual([]);
    expect(tree.decor.hollows).toEqual([]);
  });

  it('C wind hollow: a dense short side and a sparse long side', () => {
    const tree = trees.windHollow;
    const left = tree.branches.filter((b) => b.side === -1);
    const right = tree.branches.filter((b) => b.side === 1);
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
