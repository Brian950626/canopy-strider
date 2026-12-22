/**
 * Surfaces the player can stand on.
 *
 * - The swamp is solid ground: a half-space below `groundY`, clamped to ±halfWidth.
 * - Each branch's top edge is a one-way platform: the feet land on it only when they
 *   cross it from above, so the player jumps up through branches and lands on top.
 * - The trunk is not solid: in 2.5D the player is drawn in front of it.
 *
 * The player is tested as a point at its feet (centre x, bottom y). Branch counts are
 * small (one per ~200 px of altitude), so a linear scan is enough for now; the spatial
 * hash from SPEC can replace it when wind zones and pickups join the queries.
 */
import type { GroundConfig } from '../config';
import { lerp, type Vec2 } from '../core/MathUtils';
import type { Branch, TreeData } from '../world/TreeGenerator';

export const GROUND_ID = -1;

export interface SurfaceHit {
  /** Branch id, or GROUND_ID for the swamp. */
  id: number;
  /** Feet y of the surface at the queried x. */
  y: number;
}

export interface CollisionSource {
  groundY: TreeData['groundY'];
  branches: readonly Pick<Branch, 'id' | 'points' | 'widths'>[];
}

/** Feet within this many px above a branch top count as standing on it. */
const ON_SURFACE_EPSILON = 0.5;

interface BranchSurface {
  id: number;
  /** Ascending x of each sample. */
  xs: number[];
  /** Top-edge y at each sample. */
  tops: number[];
}

export class CollisionSystem {
  private branches: BranchSurface[] = [];
  private readonly byId = new Map<number, BranchSurface>();
  private groundY = 0;
  private halfWidth = 0;
  /** False once endless mode has recycled the swamp's chunk: a fall goes on into the clouds. */
  private solidGround = true;

  constructor(source: CollisionSource, ground: Pick<GroundConfig, 'halfWidth'>, solidGround = true) {
    this.rebuild(source, ground, solidGround);
  }

  /** Re-read the tree (after the DevPanel regenerates it, or endless chunks stream). */
  rebuild(source: CollisionSource, ground: Pick<GroundConfig, 'halfWidth'>, solidGround = true): void {
    this.solidGround = solidGround;
    this.groundY = source.groundY;
    this.halfWidth = Math.max(ground.halfWidth, 0);
    this.byId.clear();
    this.branches = source.branches.map((branch) => {
      const samples = branch.points.map((p, i) => ({ x: p.x, top: p.y - (branch.widths[i] ?? 0) / 2 }));
      samples.sort((a, b) => a.x - b.x);
      const surface = { id: branch.id, xs: samples.map((s) => s.x), tops: samples.map((s) => s.top) };
      this.byId.set(branch.id, surface);
      return surface;
    });
  }

  get minX(): number {
    return -this.halfWidth;
  }

  get maxX(): number {
    return this.halfWidth;
  }

  clampX(x: number): number {
    return x < -this.halfWidth ? -this.halfWidth : x > this.halfWidth ? this.halfWidth : x;
  }

  /** Feet y of surface `id` at `x`, or null where it does not exist. */
  surfaceY(id: number, x: number): number | null {
    if (id === GROUND_ID) return this.solidGround && Math.abs(x) <= this.halfWidth ? this.groundY : null;
    const surface = this.byId.get(id);
    return surface ? topAt(surface, x) : null;
  }

  /**
   * The surface the feet land on while moving from `prev` to `next`, if any: the highest
   * branch top they crossed from above, else the swamp when they end at or below it.
   * `ignoreId` is a branch being dropped through.
   */
  landing(prev: Vec2, next: Vec2, ignoreId?: number): SurfaceHit | null {
    let best: SurfaceHit | null = null;
    for (const surface of this.branches) {
      if (surface.id === ignoreId) continue;
      const topNext = topAt(surface, next.x);
      if (topNext === null) continue;
      const topPrev = topAt(surface, prev.x) ?? topNext;
      if (prev.y <= topPrev + ON_SURFACE_EPSILON && next.y >= topNext && (!best || topNext < best.y)) {
        best = { id: surface.id, y: topNext };
      }
    }
    if (best) return best;
    return this.solidGround && next.y >= this.groundY ? { id: GROUND_ID, y: this.groundY } : null;
  }

  /**
   * The branch overhead: the lowest branch top strictly above `y` at `x` and at most `reach`
   * px above it, or null. Cover from lightning; the swamp is never overhead.
   */
  ceiling(x: number, y: number, reach: number): SurfaceHit | null {
    let best: SurfaceHit | null = null;
    for (const surface of this.branches) {
      const top = topAt(surface, x);
      if (top === null || top >= y || y - top > reach) continue;
      if (!best || top > best.y) best = { id: surface.id, y: top };
    }
    return best;
  }

  /** Surface `id` under feet at (`x`, `feetY`) when it is within `snap` px, else null. */
  support(id: number, x: number, feetY: number, snap: number): SurfaceHit | null {
    const y = this.surfaceY(id, x);
    return y !== null && Math.abs(y - feetY) <= snap ? { id, y } : null;
  }
}

function topAt(surface: BranchSurface, x: number): number | null {
  const { xs, tops } = surface;
  const n = xs.length;
  if (n === 0 || x < xs[0]! || x > xs[n - 1]!) return null;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid]! <= x) lo = mid;
    else hi = mid;
  }
  const x0 = xs[lo]!;
  const x1 = xs[hi]!;
  if (x1 === x0) return Math.min(tops[lo]!, tops[hi]!);
  return lerp(tops[lo]!, tops[hi]!, (x - x0) / (x1 - x0));
}
