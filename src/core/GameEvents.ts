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
  /** A wind seed was collected; count is how many this climb has now, out of total. */
  'seed:collect': { id: number; x: number; y: number; count: number; total: number };
  /** Enough seeds for an ability (abilities.config unlocks); name is for display. */
  'ability:unlock': { ability: string; name: string };
  /** The climb reached the summit. */
  'run:finish': { time: number; seeds: number; total: number };
  /** Lightning at strike x hit the player at height y: thrown toward dir, energyLost drained. */
  'lightning:hit': { x: number; y: number; dir: -1 | 1; energyLost: number };
  /** A branch (coverId, top at y) over the player took the strike at x. */
  'lightning:shelter': { x: number; y: number; coverId: number };
}
