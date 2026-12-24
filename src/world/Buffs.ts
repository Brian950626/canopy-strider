/**
 * Buffs: finds that help for a while (buffs.config.json).
 *
 * placeBuffs hangs one over a branch in every `spacing` px of the climb; each kind has a weight
 * and an altitude it starts at. BuffField keeps what was taken and what is still working; the
 * effects themselves are SurvivalSystem's. Pure.
 */
import type { BuffId, BuffsConfig } from '../config';
import { clamp } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';
import type { Box } from './SeedField';
import type { TreeData } from './TreeGenerator';

export interface BuffSpot {
  id: number;
  kind: BuffId;
  x: number;
  y: number;
}

const BUFF_SALT = 0xb0ff;
const MIN_SPACING = 100;

export function buffIds(c: BuffsConfig): BuffId[] {
  return Object.keys(c.kinds) as BuffId[];
}

/**
 * Buffs between two altitudes of a tree. `classic` turns an altitude into the one weather goes by
 * (endless mode repeats it), so that the lightning charm is found where it storms.
 */
export function placeBuffs(tree: TreeData, c: BuffsConfig, from: number, to: number, seed: number, classic: (altitude: number) => number = (a) => a): BuffSpot[] {
  const p = c.placement;
  const rng = new SeededRandom(seed ^ BUFF_SALT);
  const spacing = Math.max(p.spacing, MIN_SPACING);
  const lo = Math.max(from, p.minAltitude);
  const out: BuffSpot[] = [];
  for (let i = 0; lo + (i + 1) * spacing <= to - p.summitClearance; i++) {
    const [pick, roll, along] = [rng.next(), rng.next(), rng.range(0.35, 0.8)];
    const branches = tree.branches.filter((b) => b.altitude >= lo + i * spacing && b.altitude < lo + (i + 1) * spacing);
    const kinds = buffIds(c).filter((id) => c.kinds[id].weight > 0 && classic(lo + i * spacing) >= c.kinds[id].fromAltitude);
    const branch = branches[Math.floor(pick * branches.length)];
    if (!branch || kinds.length === 0) continue;
    let left = roll * kinds.reduce((sum, id) => sum + c.kinds[id].weight, 0);
    const kind = kinds.find((id) => (left -= c.kinds[id].weight) < 0) ?? kinds.at(-1)!;
    const at = clamp(Math.round(along * (branch.points.length - 1)), 0, branch.points.length - 1);
    out.push({ id: i, kind, x: branch.points[at]!.x, y: branch.points[at]!.y - branch.widths[at]! / 2 - p.hover });
  }
  return out;
}

export class BuffField {
  spots: readonly BuffSpot[] = [];
  private readonly taken = new Set<number>();
  /** Seconds left of each buff that works now. */
  private readonly left = new Map<BuffId, number>();

  constructor(private readonly config: BuffsConfig) {}

  isTaken(id: number): boolean {
    return this.taken.has(id);
  }

  has(id: BuffId): boolean {
    return this.left.has(id);
  }

  /** What works now, in the order it was found, with the seconds and the share of its time left. */
  get active(): { id: BuffId; seconds: number; share: number }[] {
    return [...this.left].map(([id, seconds]) => ({ id, seconds, share: clamp(seconds / Math.max(this.config.kinds[id].time, 1e-6), 0, 1) }));
  }

  /** Take every buff the box touches; returns the new ones. */
  collect(box: Box): BuffSpot[] {
    const radius = Math.max(this.config.placement.pickupRadius, 0);
    const got = this.spots.filter((s) => !this.taken.has(s.id) && Math.hypot(s.x - clamp(s.x, box.left, box.right), s.y - clamp(s.y, box.top, box.bottom)) <= radius);
    for (const s of got) {
      this.taken.add(s.id);
      this.start(s.kind);
    }
    return got;
  }

  /** Everything is back in its place; what works goes on. */
  replant(): void {
    this.taken.clear();
  }

  /** Start a buff, or give it its full time again. */
  start(id: BuffId): void {
    this.left.set(id, Math.max(this.config.kinds[id].time, 0));
  }

  /** End a buff early (a shield that broke); false when it was not working. */
  end(id: BuffId): boolean {
    return this.left.delete(id);
  }

  /** One step; returns the buffs that ran out. */
  tick(dt: number): BuffId[] {
    const over: BuffId[] = [];
    for (const [id, seconds] of this.left) {
      if (seconds - dt > 0) this.left.set(id, seconds - dt);
      else over.push(id);
    }
    for (const id of over) this.left.delete(id);
    return over;
  }

  reset(): void {
    this.taken.clear();
    this.left.clear();
  }
}
