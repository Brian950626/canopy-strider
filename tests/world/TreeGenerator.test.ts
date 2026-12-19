import { describe, expect, it } from 'vitest';
import { createConfig, type WorldConfig } from '../../src/config';
import { generateTree, trunkAt, type TreeData } from '../../src/world/TreeGenerator';

function worldConfig(mutate?: (cfg: WorldConfig) => void): WorldConfig {
  const cfg = createConfig().world;
  mutate?.(cfg);
  return cfg;
}

const altitudeOf = (tree: TreeData, y: number) => tree.groundY - y;

describe('generateTree', () => {
  it('is deterministic for a given seed', () => {
    expect(generateTree(worldConfig())).toEqual(generateTree(worldConfig()));
  });

  it('produces a different tree for a different seed', () => {
    const a = generateTree(worldConfig((c) => (c.seed = 1)));
    const b = generateTree(worldConfig((c) => (c.seed = 2)));
    expect(a.trunk.map((s) => s.x)).not.toEqual(b.trunk.map((s) => s.x));
  });

  describe('trunk', () => {
    const cfg = worldConfig();
    const tree = generateTree(cfg);

    it('spans from the ground to the configured height', () => {
      expect(tree.trunk[0]?.altitude).toBe(0);
      expect(tree.trunk.at(-1)?.altitude).toBe(cfg.trunk.height);
      for (const s of tree.trunk) expect(s.y).toBeCloseTo(cfg.groundY - s.altitude, 9);
    });

    it('is sampled at the configured spacing, ascending', () => {
      for (let i = 1; i < tree.trunk.length; i++) {
        const gap = tree.trunk[i]!.altitude - tree.trunk[i - 1]!.altitude;
        expect(gap).toBeGreaterThan(0);
        expect(gap).toBeLessThanOrEqual(cfg.trunk.sampleSpacing + 1e-9);
      }
    });

    it('is rooted at x = 0', () => {
      expect(tree.trunk[0]?.x).toBeCloseTo(0, 9);
    });

    it('tapers: half-width never grows with altitude and ends at the top width', () => {
      for (let i = 1; i < tree.trunk.length; i++) {
        expect(tree.trunk[i]!.halfWidth).toBeLessThanOrEqual(tree.trunk[i - 1]!.halfWidth + 1e-9);
      }
      expect(tree.trunk[0]!.halfWidth).toBeCloseTo(cfg.trunk.baseHalfWidth + cfg.trunk.rootFlare, 6);
      expect(tree.trunk.at(-1)!.halfWidth).toBeCloseTo(cfg.trunk.topHalfWidth, 0);
    });

    it('sways no further than the combined sway and wobble amplitudes', () => {
      const limit = 2 * (cfg.trunk.swayAmplitude + cfg.trunk.wobbleAmplitude);
      for (const s of tree.trunk) expect(Math.abs(s.x)).toBeLessThanOrEqual(limit + 1e-9);
    });
  });

  describe('branches and anchors', () => {
    it('places branches between startAltitude and height - topMargin, ascending', () => {
      const cfg = worldConfig();
      const tree = generateTree(cfg);
      expect(tree.branches.length).toBeGreaterThan(0);
      let last = -Infinity;
      for (const b of tree.branches) {
        expect(b.altitude).toBeGreaterThanOrEqual(cfg.branches.startAltitude);
        expect(b.altitude).toBeLessThanOrEqual(cfg.trunk.height - cfg.branches.topMargin);
        expect(b.altitude).toBeGreaterThan(last);
        last = b.altitude;
      }
    });

    it('spawns roughly one branch per spacing interval', () => {
      const cfg = worldConfig();
      const tree = generateTree(cfg);
      const span = cfg.trunk.height - cfg.branches.topMargin - cfg.branches.startAltitude;
      const expected = span / cfg.branches.spacing;
      expect(tree.branches.length).toBeGreaterThan(expected * 0.7);
      expect(tree.branches.length).toBeLessThan(expected * 1.4);
    });

    it('roots every branch inside the trunk and keeps every tip clear of it (30 seeds)', () => {
      for (let seed = 1; seed <= 30; seed++) {
        const cfg = worldConfig((c) => (c.seed = seed));
        const tree = generateTree(cfg);
        for (const b of tree.branches) {
          const base = b.points[0]!;
          const tip = b.points.at(-1)!;
          const atBase = trunkAt(tree, altitudeOf(tree, base.y));
          expect(Math.abs(base.x - atBase.x)).toBeLessThanOrEqual(atBase.halfWidth);

          const atTip = trunkAt(tree, altitudeOf(tree, tip.y));
          const clearance = b.side * (tip.x - atTip.x) - atTip.halfWidth;
          expect(clearance, `seed ${seed} branch ${b.id}`).toBeGreaterThanOrEqual(
            cfg.branches.minTipClearance - 3,
          );
        }
      }
    });

    it('grows branches outward and upward from their base', () => {
      const tree = generateTree(worldConfig());
      for (const b of tree.branches) {
        const base = b.points[0]!;
        const tip = b.points.at(-1)!;
        expect(Math.sign(tip.x - base.x)).toBe(b.side);
        expect(tip.y).toBeLessThan(base.y);
      }
    });

    it('tapers branch width from base to tip', () => {
      const cfg = worldConfig();
      const tree = generateTree(cfg);
      for (const b of tree.branches) {
        expect(b.widths).toHaveLength(b.points.length);
        expect(b.widths[0]).toBeCloseTo(cfg.branches.baseThickness, 6);
        expect(b.widths.at(-1)).toBeCloseTo(cfg.branches.tipThickness, 6);
      }
    });

    it('gives every branch a tip anchor and long branches a mid anchor', () => {
      const cfg = worldConfig();
      const tree = generateTree(cfg);
      const byId = new Map(tree.anchors.map((a) => [a.id, a]));
      expect(byId.size).toBe(tree.anchors.length);
      for (const b of tree.branches) {
        const anchors = b.anchorIds.map((id) => byId.get(id)!);
        for (const a of anchors) expect(a.branchId).toBe(b.id);
        const tip = anchors.find((a) => a.kind === 'tip');
        expect(tip).toBeDefined();
        expect(tip!.x).toBeCloseTo(b.points.at(-1)!.x, 9);
        expect(tip!.y).toBeCloseTo(b.points.at(-1)!.y, 9);
        const mid = anchors.find((a) => a.kind === 'mid');
        if (mid) expect(b.length).toBeGreaterThanOrEqual(cfg.branches.midAnchorMinLength);
      }
      expect(tree.anchors.some((a) => a.kind === 'mid')).toBe(true);
    });

    it('keeps mid anchors clear of the trunk too, even with a low midAnchorT (30 seeds)', () => {
      for (let seed = 1; seed <= 30; seed++) {
        const cfg = worldConfig((c) => {
          c.seed = seed;
          c.branches.midAnchorT = 0.1;
        });
        const tree = generateTree(cfg);
        for (const a of tree.anchors.filter((x) => x.kind === 'mid')) {
          const atMid = trunkAt(tree, altitudeOf(tree, a.y));
          const side = tree.branches[a.branchId]!.side;
          expect(side * (a.x - atMid.x) - atMid.halfWidth, `seed ${seed} anchor ${a.id}`).toBeGreaterThanOrEqual(
            cfg.branches.minTipClearance - 3,
          );
        }
      }
    });
  });

  describe('robustness against DevPanel edits', () => {
    it('handles swapped min/max length and angle', () => {
      const tree = generateTree(
        worldConfig((c) => {
          c.branches.minLength = 400;
          c.branches.maxLength = 150;
          c.branches.minAngleDeg = 40;
          c.branches.maxAngleDeg = 5;
        }),
      );
      expect(tree.branches.length).toBeGreaterThan(0);
    });

    it('terminates with a tiny spacing and sample spacing', () => {
      const tree = generateTree(
        worldConfig((c) => {
          c.branches.spacing = 0;
          c.branches.spacingJitter = 5;
          c.trunk.sampleSpacing = 0;
        }),
      );
      expect(tree.branches.length).toBeLessThan(1000);
      expect(tree.trunk.length).toBeLessThan(10_000);
    });

    it('drops branches whose tips cannot clear the trunk instead of burying them', () => {
      const cfg = worldConfig((c) => {
        c.branches.minLength = 20;
        c.branches.maxLength = 20;
        c.branches.topLengthScale = 0.1;
        c.branches.embedRatio = 0;
        c.branches.minAngleDeg = 80;
        c.branches.maxAngleDeg = 80;
      });
      const tree = generateTree(cfg);
      for (const b of tree.branches) {
        const tip = b.points.at(-1)!;
        const atTip = trunkAt(tree, altitudeOf(tree, tip.y));
        expect(b.side * (tip.x - atTip.x) - atTip.halfWidth).toBeGreaterThanOrEqual(cfg.branches.minTipClearance - 3);
      }
    });

    it('never lets a drooping branch dip below the swamp surface', () => {
      const tree = generateTree(
        worldConfig((c) => {
          c.branches.startAltitude = 0;
          c.branches.minAngleDeg = -30;
          c.branches.maxAngleDeg = -30;
          c.branches.curvature = 0.6;
        }),
      );
      for (const b of tree.branches) for (const p of b.points) expect(p.y).toBeLessThanOrEqual(tree.groundY);
      for (const a of tree.anchors) expect(a.y).toBeLessThanOrEqual(tree.groundY);
    });

    it('keeps branch ids, anchor ids and anchor branchIds consistent after dropping branches', () => {
      const tree = generateTree(worldConfig((c) => (c.branches.startAltitude = 0)));
      tree.branches.forEach((b, i) => expect(b.id).toBe(i));
      tree.anchors.forEach((a, i) => {
        expect(a.id).toBe(i);
        expect(tree.branches[a.branchId]?.anchorIds).toContain(a.id);
      });
    });

    it('produces no branches when the trunk is too short for them', () => {
      const tree = generateTree(worldConfig((c) => (c.trunk.height = 300)));
      expect(tree.branches).toEqual([]);
      expect(tree.anchors).toEqual([]);
    });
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
