/**
 * What a lightning strike does to the player (weather.config.json `storm`), pure:
 * - Outside the bolt's column (more than `hitRadius` from the strike x): nothing.
 * - Under cover: a branch at most `coverHeight` above the player's head takes the strike
 *   ('sheltered'). The rule is checked at the player's x, so "stand under a branch" is what
 *   keeps you safe; the static warning gives `warningTime` to get there or step aside.
 * - Otherwise a hit, thrown away from the bolt (the way the player faces if right under it).
 * main.ts applies the outcome: knockback, stun and lost energy, effects and events.
 */
import type { SurfaceHit } from '../physics/CollisionSystem';

export interface StrikeSettings {
  hitRadius: number;
  coverHeight: number;
}

export interface StrikeTarget {
  x: number;
  /** Top of the player's head (world y, up is negative). */
  headY: number;
  facing: -1 | 1;
}

export interface CoverQuery {
  ceiling(x: number, y: number, reach: number): SurfaceHit | null;
}

export type StrikeOutcome =
  | { kind: 'miss' }
  | { kind: 'sheltered'; coverId: number; coverY: number }
  | { kind: 'hit'; dir: -1 | 1 };

export interface StormStrikeSettings extends StrikeSettings {
  knockbackSpeed: number;
  knockbackLift: number;
  stunTime: number;
  energyCost: number;
  rechargeDelay: number;
}

/** The player as a strike sees it (PlayerEntity). */
export interface StrikeVictim {
  readonly body: { readonly pos: { x: number }; readonly facing: -1 | 1 };
  readonly feetY: number;
  readonly energy: { drain(amount: number): number; pauseRecharge(seconds: number): void };
  knockback(vx: number, vy: number, stun: number): void;
}

export interface StrikeResult {
  outcome: StrikeOutcome;
  /** Energy the hit really took (0 unless hit). */
  energyLost: number;
}

/**
 * Resolve a strike at `strikeX` against the player and apply a hit: thrown away from the
 * bolt and up, stunned, `energyCost` drained and no recharge for `rechargeDelay` (so
 * landing does not hand it straight back). Shelter and misses change nothing.
 */
export function strikePlayer(strikeX: number, player: StrikeVictim, playerHeight: number, world: CoverQuery, s: StormStrikeSettings): StrikeResult {
  const { pos, facing } = player.body;
  const outcome = resolveStrike(strikeX, { x: pos.x, headY: player.feetY - playerHeight, facing }, world, s);
  if (outcome.kind !== 'hit') return { outcome, energyLost: 0 };
  player.knockback(outcome.dir * Math.max(s.knockbackSpeed, 0), -Math.max(s.knockbackLift, 0), s.stunTime);
  const energyLost = player.energy.drain(s.energyCost);
  player.energy.pauseRecharge(s.rechargeDelay);
  return { outcome, energyLost };
}

export function resolveStrike(strikeX: number, target: StrikeTarget, world: CoverQuery, s: StrikeSettings): StrikeOutcome {
  const offset = target.x - strikeX;
  if (s.hitRadius <= 0 || Math.abs(offset) > s.hitRadius) return { kind: 'miss' };
  const cover = world.ceiling(target.x, target.headY, Math.max(s.coverHeight, 0));
  if (cover) return { kind: 'sheltered', coverId: cover.id, coverY: cover.y };
  return { kind: 'hit', dir: offset > 0 ? 1 : offset < 0 ? -1 : target.facing };
}
