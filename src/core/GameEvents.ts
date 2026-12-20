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
}
