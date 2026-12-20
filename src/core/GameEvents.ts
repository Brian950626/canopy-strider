/**
 * Events sent over the game's EventBus. Gameplay emits them; effects (hitstop, shake,
 * later sound and particles) listen, so neither side imports the other.
 */
import type { PlayerStateId } from '../entities/player/PlayerStateMachine';

export interface GameEvents {
  /** Every player state change. */
  'player:state': { from: PlayerStateId; to: PlayerStateId };
  /** The vine hooked an anchor at (x, y); speed is the player's speed at that moment. */
  'grapple:hit': { x: number; y: number; speed: number };
  /** An air dash started at (x, y) along the unit direction (dirX, dirY). */
  'dash:start': { x: number; y: number; dirX: number; dirY: number };
  /** A dash was stopped by landing on a surface; speed is the dash speed at impact. */
  'dash:impact': { speed: number };
  /** Dash pressed without enough wind energy. */
  'dash:denied': Record<string, never>;
  /** Wind energy was refilled by `amount` from landing or riding into a thermal. */
  'energy:refill': { amount: number; source: 'land' | 'thermal' };
  /** Landed; speed is the downward speed just before touching down. */
  'player:land': { speed: number };
}
