/**
 * Healing potions (survival.config.json `potions`): the only way to get health back on a climb.
 *
 * placePotions stands one bottle on a branch in every `spacing` px or so of the climb, out past the
 * trunk, and at least `clear` px from the buffs, so the two are never taken for each other.
 * PotionField keeps which ones were drunk; whether a climber needs one is SurvivalSystem's to say. Pure.
 */
import type { SurvivalConfig } from '../config';
import type { Vec2 } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';
import { near, type Box } from './SeedField';
import { trunkAt, type Branch, type TreeData } from './TreeGenerator';

export type PotionConfig = SurvivalConfig['potions'];

export interface PotionSpot {
  id: number;
  x: number;
  y: number;
}

const POTION_SALT = 0x9071;
const MIN_SPACING = 100;
/** Two potions stand at least this share of `spacing` above each other. */
const APART = 1 / 3;

/** Potions between two altitudes of a tree, away from what already stands at `avoid`. */
export function placePotions(tree: TreeData, c: PotionConfig, from: number, to: number, seed: number, avoid: readonly Vec2[] = []): PotionSpot[] {
  const rng = new SeededRandom(seed ^ POTION_SALT);
  const spacing = Math.max(c.spacing, MIN_SPACING);
  const lo = Math.max(from, c.minAltitude);
  // Whole bands that fill the stretch: none of it, at the top of an endless chunk say, goes without.
  const bands = Math.max(Math.round((to - lo) / spacing), 0);
  const band = (to - lo) / bands;
  const out: PotionSpot[] = [];
  for (let i = 0; i < bands; i++) {
    const [pick, along] = [rng.next(), rng.range(0.1, 0.85)];
    const below = out.at(-1)?.y ?? Infinity;
    const free = tree.branches
      .filter((b) => b.altitude >= lo + i * band && b.altitude < lo + (i + 1) * band)
      .flatMap((b) => {
        const spots = standing(tree, b, c);
        return spots.length > 0 ? [spots[Math.floor(along * spots.length)]!] : [];
      })
      .filter((p) => below - p.y >= spacing * APART && avoid.every((a) => Math.hypot(a.x - p.x, a.y - p.y) >= c.clear));
    const spot = free[Math.floor(pick * free.length)];
    if (spot) out.push({ id: i, ...spot });
  }
  return out;
}

/** Where on a branch a bottle can stand, from the trunk outward: past the trunk, not before it. */
function standing(tree: TreeData, { points, widths }: Branch, c: PotionConfig): Vec2[] {
  return points.flatMap(({ x, y }, i) => {
    const top = y - widths[i]! / 2;
    const trunk = trunkAt(tree, tree.groundY - top);
    return Math.abs(x - trunk.x) - trunk.halfWidth >= c.trunkClearance ? [{ x, y: top - c.hover }] : [];
  });
}

export class PotionField {
  spots: readonly PotionSpot[] = [];
  private readonly drunk = new Set<number>();

  constructor(private readonly settings: PotionConfig) {}

  isTaken(id: number): boolean {
    return this.drunk.has(id);
  }

  /** The bottles in reach of the box that are still full. */
  within(box: Box): PotionSpot[] {
    return this.spots.filter((s) => !this.drunk.has(s.id) && near(box, s, this.settings.pickupRadius));
  }

  take(id: number): void {
    this.drunk.add(id);
  }

  /** Every bottle is full again. */
  reset(): void {
    this.drunk.clear();
  }
}
