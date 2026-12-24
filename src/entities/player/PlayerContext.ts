/**
 * Everything a player state may read or change during one fixed step.
 *
 * PlayerEntity owns one context and hands it to the state machine; the states are
 * stateless objects, so all mutable player data lives here and is easy to inspect.
 */
import type { DashConfig, EnergyConfig, GlideConfig, PhysicsConfig, StaminaConfig } from '../../config';
import type { EventBus } from '../../core/EventBus';
import type { GameEvents } from '../../core/GameEvents';
import type { InputReader } from '../../core/InputManager';
import type { Vec2 } from '../../core/MathUtils';
import type { CollisionSystem } from '../../physics/CollisionSystem';
import type { VerletRope } from '../../physics/VerletRope';
import type { WindSampler } from '../../physics/WindField';
import type { AnchorPoint } from './Grapple';
import type { Stamina } from './Stamina';
import type { WindEnergy } from './WindEnergy';

export type PlayerSettings = Pick<PhysicsConfig, 'player' | 'swing' | 'grapple' | 'rope'> & {
  glide: GlideConfig;
  dash: DashConfig;
  energy: EnergyConfig;
  /** Left out: holding on costs nothing. */
  stamina?: StaminaConfig;
};

/** What the world does to the climber right now: air streams, buffs, leeches, thin air. SurvivalSystem writes it before every step. */
export interface PlayerMods {
  /** Times the stamina that holding on costs. */
  drain: number;
  /** In a tree hollow: stamina comes back even while hanging. */
  resting: boolean;
  /** Times the running and air steering speed. */
  speed: number;
  /** Wind added for the glider alone, px/s (y down). */
  glideX: number;
  glideY: number;
  /** How fast the dash cooldown runs. */
  dashRecovery: number;
  /** Times the grapple's range and its aim assist. */
  grappleRange: number;
  aimAssist: number;
}

export function plainMods(): PlayerMods {
  return { drain: 1, resting: false, speed: 1, glideX: 0, glideY: 0, dashRecovery: 1, grappleRange: 1, aimAssist: 1 };
}

export interface PlayerBody {
  /** Centre of the body (also where the vine attaches). */
  pos: Vec2;
  vel: Vec2;
  /** `pos` at the start of the current step, for render interpolation. */
  prevPos: Vec2;
  /** Surface under the feet (branch id or GROUND_ID), or null in the air. */
  supportId: number | null;
  facing: -1 | 1;
}

export interface PlayerContext {
  readonly body: PlayerBody;
  readonly settings: PlayerSettings;
  world: CollisionSystem;
  anchors: readonly AnchorPoint[];
  input: InputReader;
  /** Cursor in world space this step. */
  readonly aim: Vec2;
  /** Anchor the grapple would hook right now, or null. */
  aimTarget: AnchorPoint | null;

  /** Hooked anchor while swinging. */
  anchor: AnchorPoint | null;
  /** Current rest length of the vine. */
  ropeLength: number;
  readonly rope: VerletRope;

  /** Seconds left to jump after walking off a ledge. */
  coyoteTimer: number;
  /** True from a jump until the player lets go of jump or starts falling. */
  canCutJump: boolean;
  /** Branch being dropped through, ignored by landing until the timer runs out. */
  dropThroughId: number | null;
  dropThroughTimer: number;

  /** Wind acting on the glider. */
  wind: WindSampler;
  /** Simulation seconds since creation (wind is sampled at this time). */
  time: number;
  /** Seconds jump has been held while falling; the glider opens at glide.deployDelay. */
  glideCharge: number;

  /** Optional event bus for gameplay moments (dash, landing, refills). */
  events: EventBus<GameEvents> | null;
  readonly energy: WindEnergy;
  /** Null without settings.stamina. */
  readonly stamina: Stamina | null;
  readonly mods: PlayerMods;
  /** Unit direction of the current dash. */
  readonly dashDir: Vec2;
  /** Seconds left in the current dash. */
  dashTimer: number;
  /** Air dashes left before touching ground or hooking a vine. */
  airDashesLeft: number;
  /** Air dashes granted on top of dash.airDashes by unlocked abilities (double dash). */
  extraAirDashes: number;
  /** Set by landFrom for PlayerEntity to report: the downward speed just before landing. */
  landing: { speed: number; fromDash: boolean } | null;
  /** Footing: 1 dry; lower when wet (WeatherSystem.grip) scales ground acceleration and braking. */
  grip: number;
  /** Seconds left of a lightning stun; the states read an idle input until it runs out. */
  stunTimer: number;
}
