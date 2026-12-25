/**
 * Wind seeds: the collectibles of a climb (abilities.config.json `seeds`).
 *
 * placeSeeds spreads `count` seeds evenly over the climb, one in each equal altitude slice
 * between `minAltitude` and the summit, each tied to a branch in its slice:
 * - perch seeds float above the branch's top surface, high enough that standing does not
 *   reach them but a jump does (hoverMin..hoverMax over the branch);
 * - air seeds hang out beyond the branch tip, a little below it, to be reached by gliding
 *   or dashing off the branch.
 * Placement is deterministic for a tree seed. SeedField tracks which ones were collected.
 */
import type { AbilitiesConfig, WorldConfig } from '../config';
import { clamp, type Vec2 } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';
import { trunkAt, type Branch, type TreeData } from './TreeGenerator';

/** perch: over a branch top; air: off a branch tip; lift: up an open gap's updraft. */
export type SeedKind = 'perch' | 'air' | 'lift';

export interface SeedSpot {
  id: number;
  x: number;
  y: number;
  altitude: number;
  kind: SeedKind;
  /** The branch it belongs to (a perch above it, or an air seed off its tip); -1 for a lift seed. */
  branchId: number;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Whether a point lies within `radius` of a box: how everything on the tree is picked up. */
export function near(box: Box, p: Vec2, radius: number): boolean {
  return Math.hypot(p.x - clamp(p.x, box.left, box.right), p.y - clamp(p.y, box.top, box.bottom)) <= Math.max(radius, 0);
}

/** Decorrelates seed placement from the tree, which shares the world seed. */
const SEED_SALT = 0x5eed;

/** Lowest possible summit: never at the start itself, whatever the offset. */
const MIN_SUMMIT = 1;

/** Altitude that ends a climb: the highest branch, plus world.config `summit.offset`. */
export function summitAltitude(tree: TreeData, summit: WorldConfig['summit']): number {
  let top = 0;
  for (const b of tree.branches) top = Math.max(top, b.altitude);
  return Math.max(Math.min(top + summit.offset, tree.height), MIN_SUMMIT);
}

/**
 * `halfWidth` is the world's half width (world.config ground.halfWidth): air seeds stay
 * inside it. Every seed sits at least summitClearance below the summit, so collecting it
 * (a perch seed: standing on its branch and jumping) never crosses the finish line first.
 */
export function placeSeeds(tree: TreeData, s: AbilitiesConfig['seeds'], summit: number, seed: number, halfWidth: number): SeedSpot[] {
  const rng = new SeededRandom(seed ^ SEED_SALT);
  const count = Math.max(0, Math.round(s.count));
  const ceiling = summit - Math.max(s.summitClearance, 0);
  const from = s.minAltitude < ceiling ? Math.max(s.minAltitude, 0) : 0;
  const slice = count > 0 ? Math.max(ceiling - from, 0) / count : 0;
  const spots: SeedSpot[] = [];
  if (tree.branches.length === 0) return spots;
  const fits = (pos: Vec2) => tree.groundY - pos.y <= ceiling;

  for (let i = 0; i < count; i++) {
    const lo = from + i * slice;
    const hi = lo + slice;
    // A slice centred in an open gap has no branch to tie to: its seed rides the gap's updraft.
    const mid = (lo + hi) / 2;
    const gap = tree.terrain.gaps.findIndex((g) => mid > g.from && mid < g.to);
    const lift = gap >= 0 ? tree.terrain.updrafts[gap] : undefined;
    if (lift && lift.strength > 0) {
      const g = tree.terrain.gaps[gap]!;
      const inset = clamp(s.liftInset, 0, (g.to - g.from) / 2);
      const altitude = clamp(mid, g.from + inset, g.to - inset);
      if (altitude <= ceiling) {
        const edge = Math.max(halfWidth - s.pickupRadius, 0);
        spots.push({ id: spots.length, x: clamp(lift.x, -edge, edge), y: tree.groundY - altitude, altitude, kind: 'lift', branchId: -1 });
        continue;
      }
    }
    const inSlice = tree.branches.filter((b) => b.altitude >= lo && b.altitude < hi);
    const candidates = inSlice.length > 0 ? inSlice : [nearest(tree.branches, (lo + hi) / 2)];
    const start = Math.floor(rng.next() * candidates.length);
    const preferPerch = rng.chance(s.perchShare);
    let placed: { pos: Vec2; kind: SeedKind; branch: Branch } | null = null;
    // Try the chosen branch and kind first, then the other kind, then the slice's other branches.
    for (let k = 0; k < candidates.length && !placed; k++) {
      const branch = candidates[(start + k) % candidates.length]!;
      for (const kind of (preferPerch ? ['perch', 'air'] : ['air', 'perch']) as SeedKind[]) {
        if (kind === 'air' && branch.kind === 'crossbar') continue; // its ends are decks over and under gaps
        const pos = kind === 'perch' ? perchOver(tree, branch, s, rng) : offTip(tree, branch, s, rng, halfWidth);
        if (fits(pos)) {
          placed = { pos, kind, branch };
          break;
        }
      }
    }
    if (!placed) {
      // Nothing in this slice fits under the ceiling: an air seed off the highest branch that does.
      const low = tree.branches.filter((b) => b.kind !== 'crossbar' && b.points[b.points.length - 1]!.y >= tree.groundY - ceiling);
      if (low.length === 0) continue;
      const branch = nearest(low, ceiling);
      placed = { pos: offTip(tree, branch, s, rng, halfWidth), kind: 'air', branch };
      if (!fits(placed.pos)) continue;
    }
    const { pos, kind, branch } = placed;
    spots.push({ id: spots.length, x: pos.x, y: pos.y, altitude: tree.groundY - pos.y, kind, branchId: branch.id });
  }
  return spots;
}

function nearest(branches: Branch[], altitude: number): Branch {
  let best = branches[0]!;
  for (const b of branches) if (Math.abs(b.altitude - altitude) < Math.abs(best.altitude - altitude)) best = b;
  return best;
}

/**
 * Above the branch's top surface, between perchFrom and the tip, and at least
 * trunkClearance out from the trunk's edge (the trunk is not something to stand on).
 */
function perchOver(tree: TreeData, branch: Branch, s: AbilitiesConfig['seeds'], rng: SeededRandom): Vec2 {
  const last = branch.points.length - 1;
  const first = Math.min(Math.max(1, Math.round(clamp(s.perchFrom, 0, 1) * last)), last);
  const clear: number[] = [];
  for (let k = first; k <= last; k++) {
    // The trunk where the player would stand (it sways, so its base height is not enough).
    const p = branch.points[k]!;
    const trunk = trunkAt(tree, tree.groundY - (p.y - branch.widths[k]! / 2));
    if (Math.abs(p.x - trunk.x) - trunk.halfWidth >= s.trunkClearance) clear.push(k);
  }
  const pick = Math.floor(rng.next() * Math.max(clear.length, 1));
  const k = clear.length > 0 ? clear[pick]! : last;
  const p = branch.points[k]!;
  const top = p.y - branch.widths[k]! / 2;
  return { x: p.x, y: top - rng.range(s.hoverMin, s.hoverMax) };
}

/** Out past the tip, away from the trunk, slightly below it; inside the world. */
function offTip(tree: TreeData, branch: Branch, s: AbilitiesConfig['seeds'], rng: SeededRandom, halfWidth: number): Vec2 {
  const tip = branch.points[branch.points.length - 1]!;
  const offset = rng.range(Math.max(Math.min(s.airOffsetMin, s.airOffsetMax), 0), Math.max(s.airOffsetMin, s.airOffsetMax, 0));
  const drop = rng.range(Math.max(Math.min(s.airDropMin, s.airDropMax), 0), Math.max(s.airDropMin, s.airDropMax, 0));
  const edge = Math.max(halfWidth - s.pickupRadius, 0);
  // Never into the swamp (a low droop's tip is close to it).
  return { x: clamp(tip.x + branch.side * offset, -edge, edge), y: Math.min(tip.y + drop, tree.groundY - s.pickupRadius) };
}

export class SeedField {
  /** Every seed collected this climb, also ones whose chunk was recycled since (endless). */
  private readonly taken = new Set<number>();
  private list: readonly SeedSpot[];

  /** `settings` is read live, so DevPanel edits of pickupRadius apply at once. */
  constructor(
    spots: readonly SeedSpot[],
    private readonly settings: { pickupRadius: number },
  ) {
    this.list = spots;
  }

  get spots(): readonly SeedSpot[] {
    return this.list;
  }

  /** Swap the seeds in play (endless chunks loaded or recycled), keeping every one collected. */
  setSpots(spots: readonly SeedSpot[]): void {
    this.list = spots;
  }

  /** The player's box swept from its previous to its current centre (no tunnelling). */
  static sweep(prev: Vec2, pos: Vec2, width: number, height: number): Box {
    return {
      left: Math.min(prev.x, pos.x) - width / 2,
      right: Math.max(prev.x, pos.x) + width / 2,
      top: Math.min(prev.y, pos.y) - height / 2,
      bottom: Math.max(prev.y, pos.y) + height / 2,
    };
  }

  /** Collect every remaining seed within pickupRadius of the box; returns the new ones. */
  collect(box: Box): SeedSpot[] {
    const got = this.spots.filter((spot) => !this.taken.has(spot.id) && near(box, spot, this.settings.pickupRadius));
    for (const spot of got) this.taken.add(spot.id);
    return got;
  }

  /** Mark a seed collected without touching it (DevPanel). */
  take(id: number): boolean {
    if (this.taken.has(id) || !this.spots.some((s) => s.id === id)) return false;
    this.taken.add(id);
    return true;
  }

  isCollected(id: number): boolean {
    return this.taken.has(id);
  }

  get collected(): number {
    return this.taken.size;
  }

  get remaining(): SeedSpot[] {
    return this.spots.filter((s) => !this.taken.has(s.id));
  }

  reset(): void {
    this.taken.clear();
  }
}
