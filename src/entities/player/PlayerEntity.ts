/**
 * The wind-walker: physics body, state machine and grapple vine.
 *
 * Pure simulation, no Pixi: PlayerRenderer draws it from `body`, `rope` and the
 * interpolation helpers here, the same data/view split as TreeGenerator/TreeRenderer,
 * which keeps all of the player's behaviour testable in Node.
 *
 * Call `update(dt, input, aim)` once per fixed step after `input.beginStep(dt)`.
 * Gameplay moments are published on the optional EventBus ('player:state', 'grapple:hit')
 * so effects such as hitstop and screen shake never reach into the player.
 */
import type { EventBus } from '../../core/EventBus';
import type { GameEvents } from '../../core/GameEvents';
import type { InputReader } from '../../core/InputManager';
import { lerp, type Vec2, clamp } from '../../core/MathUtils';
import { GROUND_ID, type CollisionSystem } from '../../physics/CollisionSystem';
import { VerletRope } from '../../physics/VerletRope';
import { CALM_WIND, type WindSampler } from '../../physics/WindField';
import { pickAnchor, type AnchorPoint } from './Grapple';
import { plainMods, type PlayerBody, type PlayerContext, type PlayerMods, type PlayerSettings } from './PlayerContext';
import { airDashAllowance, emit, feetY, setFeetY } from './PlayerMotion';
import { PlayerStateMachine, type PlayerStateId } from './PlayerStateMachine';
import { AirborneState } from './states/AirborneState';
import { DashingState } from './states/DashingState';
import { GlidingState } from './states/GlidingState';
import { Stamina, type StaminaUse } from './Stamina';
import { WindEnergy } from './WindEnergy';
import { GroundedState } from './states/GroundedState';
import { SwingingState } from './states/SwingingState';

/** Spawn test: feet within this many px of a surface count as standing on it. */
const SPAWN_SNAP = 0.5;
/** Absorbs float error so a stun of n fixed steps lasts exactly n steps. */
const STUN_EPSILON = 1e-9;

const IDLE_INPUT: InputReader = {
  isDown: () => false,
  wasPressed: () => false,
  wasReleased: () => false,
  hasBuffered: () => false,
  consumeBuffered: () => false,
  axisX: () => 0,
  axisY: () => 0,
  pointerActive: () => false,
};

export interface PlayerOptions {
  /** Wind acting on the glider; calm when left out. */
  wind?: WindSampler;
  events?: EventBus<GameEvents>;
}

export class PlayerEntity {
  readonly fsm: PlayerStateMachine<PlayerContext>;
  private readonly ctx: PlayerContext;

  constructor(
    settings: PlayerSettings,
    world: CollisionSystem,
    anchors: readonly AnchorPoint[],
    private readonly options: PlayerOptions = {},
  ) {
    const body: PlayerBody = {
      pos: { x: 0, y: 0 },
      vel: { x: 0, y: 0 },
      prevPos: { x: 0, y: 0 },
      supportId: null,
      facing: 1,
    };
    this.ctx = {
      body,
      settings,
      world,
      anchors,
      input: IDLE_INPUT,
      aim: { x: 0, y: 0 },
      aimTarget: null,
      anchor: null,
      ropeLength: 0,
      rope: new VerletRope(settings.rope),
      coyoteTimer: 0,
      canCutJump: false,
      dropThroughId: null,
      dropThroughTimer: 0,
      wind: options.wind ?? CALM_WIND,
      time: 0,
      glideCharge: 0,
      events: options.events ?? null,
      energy: new WindEnergy(settings.energy),
      stamina: settings.stamina ? new Stamina(settings.stamina) : null,
      mods: plainMods(),
      dashDir: { x: 1, y: 0 },
      dashTimer: 0,
      airDashesLeft: settings.dash.airDashes,
      extraAirDashes: 0,
      landing: null,
      grip: 1,
      stunTimer: 0,
    };
    this.fsm = new PlayerStateMachine(
      [GroundedState, AirborneState, SwingingState, GlidingState, DashingState],
      this.ctx,
      'airborne',
    );
    this.fsm.onTransition = (from, to) => this.publish(from, to);
  }

  get body(): PlayerBody {
    return this.ctx.body;
  }

  get state(): PlayerStateId {
    return this.fsm.current;
  }

  /** Simulation seconds; wind is sampled at this time. */
  /** Footing, 1 dry; set from WeatherSystem.grip each step. */
  get grip(): number {
    return this.ctx.grip;
  }

  set grip(value: number) {
    this.ctx.grip = value;
  }

  /** Extra air dashes per air stint from unlocked abilities (double dash). */
  get extraAirDashes(): number {
    return this.ctx.extraAirDashes;
  }

  /** Takes effect at once: an unlock in mid-air adds its dash now; removing one takes it away. */
  set extraAirDashes(value: number) {
    const next = Math.max(0, Math.round(value));
    const delta = next - this.ctx.extraAirDashes;
    this.ctx.extraAirDashes = next;
    this.ctx.airDashesLeft = clamp(this.ctx.airDashesLeft + delta, 0, airDashAllowance(this.ctx));
  }

  /** Wind energy, spent by the air dash. */
  get energy(): WindEnergy {
    return this.ctx.energy;
  }

  /** Strength to hold on; null when the settings have none. */
  get stamina(): Stamina | null {
    return this.ctx.stamina;
  }

  /** What the world does to the climber (see PlayerMods); write to it before a step. */
  get mods(): PlayerMods {
    return this.ctx.mods;
  }

  get time(): number {
    return this.ctx.time;
  }

  get feetY(): number {
    return feetY(this.ctx);
  }

  get anchor(): AnchorPoint | null {
    return this.ctx.anchor;
  }

  get ropeLength(): number {
    return this.ctx.ropeLength;
  }

  get rope(): VerletRope {
    return this.ctx.rope;
  }

  /** The anchor a grapple would hook right now (for the aim reticle). */
  get aimTarget(): AnchorPoint | null {
    return this.ctx.aimTarget;
  }

  /** Place the player with its feet at (x, feetY), at rest, grounded if a surface is there. */
  spawn(x: number, feetYAt: number): void {
    const ctx = this.ctx;
    const { body, world } = ctx;
    // A respawn starts clean: no vine, no leftover jump or drop-through windows.
    ctx.anchor = null;
    ctx.aimTarget = null;
    ctx.ropeLength = 0;
    ctx.coyoteTimer = 0;
    ctx.canCutJump = false;
    ctx.dropThroughId = null;
    ctx.dropThroughTimer = 0;
    ctx.glideCharge = 0;
    ctx.energy.reset();
    ctx.stamina?.reset();
    Object.assign(ctx.mods, plainMods());
    ctx.airDashesLeft = airDashAllowance(ctx);
    ctx.dashTimer = 0;
    ctx.landing = null;
    ctx.stunTimer = 0;
    body.vel.x = body.vel.y = 0;
    body.pos.x = world.clampX(x);
    setFeetY(this.ctx, feetYAt);
    const hit = world.landing({ x: body.pos.x, y: feetYAt - SPAWN_SNAP }, { x: body.pos.x, y: feetYAt + SPAWN_SNAP });
    if (hit) setFeetY(this.ctx, hit.y);
    body.supportId = hit ? hit.id : null;
    body.prevPos.x = body.pos.x;
    body.prevPos.y = body.pos.y;
    this.fsm.set(hit ? 'grounded' : 'airborne');
  }

  /** Swap in a regenerated tree: lets go of the vine and re-spawns in place. */
  setWorld(world: CollisionSystem, anchors: readonly AnchorPoint[]): void {
    this.ctx.world = world;
    this.ctx.anchors = anchors;
    this.ctx.aimTarget = null;
    this.spawn(this.ctx.body.pos.x, this.feetY);
  }

  /** Change what the grapple may hook (a dead twig broke or regrew), in place: no respawn. */
  setAnchors(anchors: readonly AnchorPoint[]): void {
    this.ctx.anchors = anchors;
    const aimed = this.ctx.aimTarget;
    if (aimed && !anchors.includes(aimed)) this.ctx.aimTarget = null;
  }

  /** Let go of the vine now (its anchor snapped), keeping the velocity; no-op when not swinging. */
  dropVine(): void {
    if (this.fsm.current !== 'swinging') return;
    this.fsm.set(this.ctx.body.supportId === GROUND_ID ? 'grounded' : 'airborne'); // exit clears the anchor
  }

  /** The air dashes of a fresh air stint (a copper blossom's discharge). */
  refreshAirDashes(): void {
    this.ctx.airDashesLeft = airDashAllowance(this.ctx);
  }

  /** True while a lightning stun ignores the controls. */
  get stunned(): boolean {
    return this.ctx.stunTimer > 0;
  }

  /**
   * Thrown by a lightning strike: off the vine, glider folded, dash cut, flung at (vx, vy)
   * and stunned for `stun` seconds, so the throw is not cancelled by the very next input.
   */
  knockback(vx: number, vy: number, stun: number): void {
    const ctx = this.ctx;
    ctx.coyoteTimer = 0;
    ctx.canCutJump = false;
    ctx.glideCharge = 0;
    ctx.dashTimer = 0;
    // Now, not at the next update: hitstop freezes the steps right after a hit.
    ctx.aimTarget = null;
    ctx.dropThroughId = null; // thrown clear: it lands on that branch again
    ctx.dropThroughTimer = 0;
    if (this.fsm.current !== 'airborne') this.fsm.set('airborne'); // exits drop the vine and glider
    ctx.body.supportId = null;
    ctx.body.vel.x = vx;
    ctx.body.vel.y = vy;
    ctx.stunTimer = Math.max(ctx.stunTimer, stun, 0);
  }

  update(dt: number, input: InputReader, aim: Vec2): void {
    const ctx = this.ctx;
    const { body, settings } = ctx;
    // Stunned: the states see no buttons held at all, and the real presses stay unspent.
    ctx.input = ctx.stunTimer > 0 ? IDLE_INPUT : input;
    ctx.aim.x = aim.x;
    ctx.aim.y = aim.y;
    body.prevPos.x = body.pos.x;
    body.prevPos.y = body.pos.y;

    // Nothing to aim at while hooked, or while stunned (the reticle would promise a hook).
    ctx.aimTarget = ctx.anchor || ctx.stunTimer > 0
      ? null
      : pickAnchor(ctx.anchors, body.pos, ctx.aim, {
          maxRange: settings.grapple.maxRange * ctx.mods.grappleRange,
          minRange: settings.swing.minLength,
          aimAssistRadius: settings.grapple.aimAssistRadius * ctx.mods.aimAssist,
        });

    this.fsm.update(dt);
    ctx.time += dt;
    if (ctx.stunTimer > 0) ctx.stunTimer = ctx.stunTimer - dt <= STUN_EPSILON ? 0 : ctx.stunTimer - dt;
    this.updateEnergy(dt);
    this.updateStamina(dt);

    if (ctx.anchor) {
      ctx.aimTarget = null; // nothing to aim at while hooked
      ctx.rope.setLength(ctx.ropeLength);
      ctx.rope.step(dt, ctx.anchor, body.pos, settings.player.gravity * settings.rope.gravityScale);
    }
  }

  /**
   * Wind energy for this step: cooldown, ground regeneration, thermal bonus and regeneration,
   * and the landing refill. Landings are reported here, from what landFrom recorded, so only
   * real touch-downs count (not respawns, nor letting go of the vine while on the swamp).
   */
  private updateEnergy(dt: number): void {
    const ctx = this.ctx;
    const { body, energy } = ctx;
    // The landing refill first, so it is reported in full rather than after this step's regen.
    const landing = ctx.landing;
    if (landing) {
      ctx.landing = null;
      if (landing.fromDash) emit(ctx, 'dash:impact', { speed: ctx.settings.dash.speed });
      else emit(ctx, 'player:land', { speed: landing.speed });
      const added = energy.refill(ctx.settings.energy.landRefill);
      if (added > 0) emit(ctx, 'energy:refill', { amount: added, source: 'land' });
    }
    const lift = ctx.wind.thermalLift(body.pos.x, body.pos.y, ctx.time);
    if (ctx.mods.dashRecovery > 1) energy.hasten(dt * (ctx.mods.dashRecovery - 1));
    const bonus = energy.tick(dt, { grounded: this.state === 'grounded', thermalLift: lift });
    if (bonus > 0) emit(ctx, 'energy:refill', { amount: bonus, source: 'thermal' });
  }

  /** Holding on costs strength; out of it, the hands slip off the vine or the glider folds. */
  private updateStamina(dt: number): void {
    const { stamina, mods, body, input } = this.ctx;
    if (!stamina) return;
    const use: StaminaUse = mods.resting
      ? 'rest'
      : this.state === 'grounded' || body.supportId === GROUND_ID
        ? 'ground'
        : this.state === 'swinging'
          ? input.axisY() < 0 ? 'reel' : 'swing'
          : this.state === 'gliding' ? 'glide' : 'air';
    if (!stamina.tick(dt, use, mods.drain)) return;
    emit(this.ctx, 'stamina:slip', { x: body.pos.x, y: body.pos.y });
    if (this.state !== 'airborne') this.fsm.set('airborne'); // leaving the state drops the vine
  }

  private publish(from: PlayerStateId, to: PlayerStateId): void {
    const events = this.options.events;
    if (!events) return;
    events.emit('player:state', { from, to });
    const { anchor, body } = this.ctx;
    if (to === 'swinging' && anchor) {
      events.emit('grapple:hit', { x: anchor.x, y: anchor.y, speed: Math.hypot(body.vel.x, body.vel.y) });
    }
  }

  /** A frozen step (hitstop): keep the current pose for rendering, body and vine. */
  hold(): void {
    const { body, rope } = this.ctx;
    body.prevPos.x = body.pos.x;
    body.prevPos.y = body.pos.y;
    if (this.ctx.anchor) rope.hold();
  }

  /** Body centre interpolated between the last two steps. */
  renderPosition(alpha: number, out: Vec2 = { x: 0, y: 0 }): Vec2 {
    const { pos, prevPos } = this.ctx.body;
    out.x = lerp(prevPos.x, pos.x, alpha);
    out.y = lerp(prevPos.y, pos.y, alpha);
    return out;
  }
}
