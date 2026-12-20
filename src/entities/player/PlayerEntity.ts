/**
 * The wind-walker: physics body, state machine and grapple vine.
 *
 * Pure simulation, no Pixi: PlayerRenderer draws it from `body`, `rope` and the
 * interpolation helpers here, the same data/view split as TreeGenerator/TreeRenderer,
 * which keeps all of the player's behaviour testable in Node.
 *
 * Call `update(dt, input, aim)` once per fixed step after `input.beginStep(dt)`.
 */
import type { InputReader } from '../../core/InputManager';
import { lerp, type Vec2 } from '../../core/MathUtils';
import type { CollisionSystem } from '../../physics/CollisionSystem';
import { VerletRope } from '../../physics/VerletRope';
import { pickAnchor, type AnchorPoint } from './Grapple';
import type { PlayerBody, PlayerContext, PlayerSettings } from './PlayerContext';
import { feetY, setFeetY } from './PlayerMotion';
import { PlayerStateMachine, type PlayerStateId } from './PlayerStateMachine';
import { AirborneState } from './states/AirborneState';
import { GroundedState } from './states/GroundedState';
import { SwingingState } from './states/SwingingState';

/** Spawn test: feet within this many px of a surface count as standing on it. */
const SPAWN_SNAP = 0.5;

const IDLE_INPUT: InputReader = {
  isDown: () => false,
  wasPressed: () => false,
  wasReleased: () => false,
  hasBuffered: () => false,
  consumeBuffered: () => false,
  axisX: () => 0,
  axisY: () => 0,
};

export class PlayerEntity {
  readonly fsm: PlayerStateMachine<PlayerContext>;
  private readonly ctx: PlayerContext;

  constructor(settings: PlayerSettings, world: CollisionSystem, anchors: readonly AnchorPoint[]) {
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
    };
    this.fsm = new PlayerStateMachine([GroundedState, AirborneState, SwingingState], this.ctx, 'airborne');
  }

  get body(): PlayerBody {
    return this.ctx.body;
  }

  get state(): PlayerStateId {
    return this.fsm.current;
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

  update(dt: number, input: InputReader, aim: Vec2): void {
    const ctx = this.ctx;
    const { body, settings } = ctx;
    ctx.input = input;
    ctx.aim.x = aim.x;
    ctx.aim.y = aim.y;
    body.prevPos.x = body.pos.x;
    body.prevPos.y = body.pos.y;

    ctx.aimTarget = ctx.anchor
      ? null
      : pickAnchor(ctx.anchors, body.pos, ctx.aim, {
          maxRange: settings.grapple.maxRange,
          minRange: settings.swing.minLength,
          aimAssistRadius: settings.grapple.aimAssistRadius,
        });

    this.fsm.update(dt);

    if (ctx.anchor) {
      ctx.aimTarget = null; // nothing to aim at while hooked
      ctx.rope.setLength(ctx.ropeLength);
      ctx.rope.step(dt, ctx.anchor, body.pos, settings.player.gravity * settings.rope.gravityScale);
    }
  }

  /** Body centre interpolated between the last two steps. */
  renderPosition(alpha: number, out: Vec2 = { x: 0, y: 0 }): Vec2 {
    const { pos, prevPos } = this.ctx.body;
    out.x = lerp(prevPos.x, pos.x, alpha);
    out.y = lerp(prevPos.y, pos.y, alpha);
    return out;
  }
}
