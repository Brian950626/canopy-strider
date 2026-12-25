/**
 * Events sent over the game's EventBus. Gameplay emits them; effects (hitstop, shake,
 * later sound and particles) listen, so neither side imports the other.
 */
import type { BuffId, HazardKind } from '../config';
import type { PlayerStateId } from '../entities/player/PlayerStateMachine';

/**
 * Special anchors (world.config `specialAnchors`):
 * - spring 彈性藤芽: letting go of it flings the player on (a boost along the swing, plus lift);
 * - deadwood 限時枯枝: snaps `deadwoodBreakTime` s after it is hooked, then regrows;
 * - rod 避雷銅花: charges in the storm and draws nearby lightning; hooking it charged refills.
 */
export type SpecialKind = 'spring' | 'deadwood' | 'rod';

/** Moves that extend a flow combo (abilities.config `combo`). */
export type ComboLinkKind = 'swing' | 'thermal' | 'dash' | 'spring' | 'deadwood' | 'rod';

/** Why a chain was lost instead of banked: a lightning stun, or a dead twig snapping under the player. */
export type ComboDropReason = 'stun' | 'snap';

/** What ends a run early: the clouds or the mist tide (endless), the rising miasma, or no health left. */
export type DefeatCause = 'clouds' | 'tide' | 'miasma' | 'hp';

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
  /** The run ended before a summit; `altitude` is the best reached. */
  'run:fall': { time: number; seeds: number; altitude: number; cause: DefeatCause };

  /** Strength ran out: off the vine, or the glider folded. */
  'stamina:slip': { x: number; y: number };
  /** Hook pressed with no strength to hold it. */
  'stamina:denied': Record<string, never>;
  /** Lost `amount` health (`share` of the whole) at (x, y); dir is where it throws the climber. */
  'player:hurt': { x: number; y: number; dir: -1 | 1; amount: number; share: number; source: HazardKind | 'lightning' };
  /** The amber shield took a hit. */
  'shield:break': { x: number; y: number };
  /** A leech bit on, or was shaken off; `count` still hold on. */
  'leech:cling': { x: number; y: number; count: number };
  'leech:shake': { x: number; y: number; count: number };
  /** A beetle or hornet was knocked away by a dash. */
  'hazard:swat': { kind: HazardKind; x: number; y: number };
  /** A rock is about to fall at x; it came down at (x, y), `nearness` 1 beside the climber to 0 far off. */
  'rock:warn': { x: number; y: number };
  'rock:impact': { x: number; y: number; nearness: number };
  /** The lightning charm turned a strike into `energy` wind energy. */
  'charm:absorb': { x: number; y: number; energy: number };
  /** A buff was picked up (`index` is its place in buffs.config.json), or its time ran out. */
  'buff:gain': { id: BuffId; index: number; x: number; y: number };
  'buff:end': { id: BuffId };
  /** A healing potion gave back `amount` health (`share` of the whole); it stood at (x, y). */
  'potion:drink': { x: number; y: number; amount: number; share: number };
  /** Entered an air stream. */
  'stream:enter': { x: number; y: number };
  /** Lightning at strike x hit the player at height y: thrown toward dir, energyLost drained. */
  'lightning:hit': { x: number; y: number; dir: -1 | 1; energyLost: number };
  /** A branch (coverId, top at y) over the player took the strike at x. */
  'lightning:shelter': { x: number; y: number; coverId: number };

  /** The vine hooked special anchor `id` (an anchor id) of `kind` at (x, y). */
  'special:hook': { id: number; kind: SpecialKind; x: number; y: number };
  /** Let go of a spring bud: flung on at `speed` px/s (after the boost). */
  'spring:launch': { id: number; x: number; y: number; speed: number };
  /** Let go of a cracking dead twig before it snapped. */
  'deadwood:escape': { id: number; x: number; y: number };
  /** A dead twig snapped; `holding` is true when the player was still hanging from it (vine cut). */
  'deadwood:snap': { id: number; x: number; y: number; holding: boolean };
  /** A copper blossom reached full charge (from the storm, or a strike it drew). */
  'rod:charged': { id: number; x: number; y: number };
  /** A copper blossom drew the lightning strike that was aimed near the player. */
  'rod:strike': { id: number; x: number; y: number };
  /** A charged copper blossom was hooked: `energy` wind energy refilled, air dashes restored. */
  'rod:discharge': { id: number; x: number; y: number; energy: number };

  /** A flow combo grew: `links` moves so far, the multiplier now, and the chain's raw points. */
  'combo:link': { kind: ComboLinkKind; links: number; multiplier: number; points: number };
  /** A chain ended safely (landing, timeout or summit): `score` = points x multiplier, added to `total`. */
  'combo:bank': { links: number; multiplier: number; score: number; total: number };
  /** A chain was lost (stun, or a snap under the player); nothing is added. */
  'combo:drop': { links: number; multiplier: number; reason: ComboDropReason };
}
