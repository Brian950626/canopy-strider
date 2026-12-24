/**
 * Small movement helpers shared by the player states.
 */
import type { PlayerConfig } from '../../config';
import type { GameEvents } from '../../core/GameEvents';
import type { Vec2 } from '../../core/MathUtils';
import type { PlayerContext } from './PlayerContext';

/** The player settings with the running speed as it is now (a leech slows it). */
export function paceOf(ctx: PlayerContext): PlayerConfig {
  const { player } = ctx.settings;
  return ctx.mods.speed === 1 ? player : { ...player, runSpeed: player.runSpeed * Math.max(ctx.mods.speed, 0) };
}

/** Move `value` toward `target` by at most `maxDelta`. */
export function approach(value: number, target: number, maxDelta: number): number {
  return value < target ? Math.min(value + maxDelta, target) : Math.max(value - maxDelta, target);
}

export function feetY(ctx: PlayerContext): number {
  return ctx.body.pos.y + ctx.settings.player.height / 2;
}

export function feetOf(ctx: PlayerContext): Vec2 {
  return { x: ctx.body.pos.x, y: feetY(ctx) };
}

export function setFeetY(ctx: PlayerContext, y: number): void {
  ctx.body.pos.y = y - ctx.settings.player.height / 2;
}

/**
 * After moving through the air from feet position `before`: land on the first surface
 * crossed (skipping a branch being dropped through) and tick the drop-through window.
 * The window ticks after the test, so even a 0 s window skips the branch for one step.
 * Returns true when the player landed (feet snapped, vertical speed zeroed).
 */
export function landFrom(ctx: PlayerContext, before: Vec2, dt: number): boolean {
  const { body, world } = ctx;
  const hit = world.landing(before, feetOf(ctx), ctx.dropThroughId ?? undefined);
  if (ctx.dropThroughId !== null) {
    ctx.dropThroughTimer -= dt;
    if (ctx.dropThroughTimer <= 0) {
      ctx.dropThroughId = null;
      ctx.dropThroughTimer = 0;
    }
  }
  if (!hit) return false;
  // Recorded before the speed is zeroed, so the landing can be reported with its impact.
  ctx.landing = { speed: Math.max(body.vel.y, 0), fromDash: false };
  setFeetY(ctx, hit.y);
  body.vel.y = 0;
  body.supportId = hit.id;
  return true;
}

/** Move horizontally by `dx`, stopping dead at the edge of the swamp; true if it stopped. */
export function moveX(ctx: PlayerContext, dx: number): boolean {
  const { body, world } = ctx;
  const next = body.pos.x + dx;
  const clamped = world.clampX(next);
  body.pos.x = clamped;
  if (clamped === next) return false;
  body.vel.x = 0;
  return true;
}

export function emit<K extends keyof GameEvents>(ctx: PlayerContext, type: K, payload: GameEvents[K]): void {
  ctx.events?.emit(type, payload);
}

/**
 * Should a buffered dash start now? Checked in the air (Airborne, Gliding).
 * - Still cooling down: keep the press buffered, it fires when the cooldown ends.
 * - No air dash left, not enough energy or no strength left: spend the press and say so ('dash:denied').
 */
export function tryDash(ctx: PlayerContext): boolean {
  const { input, energy } = ctx;
  if (!input.hasBuffered('dash') || energy.cooldown > 0) return false;
  input.consumeBuffered('dash');
  if (ctx.airDashesLeft <= 0 || !energy.canAfford() || ctx.stamina?.exhausted) {
    emit(ctx, 'dash:denied', {});
    return false;
  }
  return true;
}

/**
 * Running on a surface: accelerate toward runSpeed, brake harder when turning or idle.
 * `grip` (1 dry, lower when wet) scales both, so a wet trunk is slippery.
 */
export function groundControl(vx: number, axis: number, p: PlayerConfig, dt: number, grip = 1): number {
  const g = Math.max(grip, 0);
  if (axis === 0) return approach(vx, 0, p.groundDecel * g * dt);
  const rate = vx * axis < 0 || Math.abs(vx) > p.runSpeed ? p.groundDecel : p.groundAccel;
  return approach(vx, axis * p.runSpeed, rate * g * dt);
}

/** Steering in the air: never brakes a launch that is faster than running in the held direction. */
export function airControl(vx: number, axis: number, p: PlayerConfig, dt: number): number {
  if (axis === 0) return approach(vx, 0, p.airDecel * dt);
  if (vx * axis >= p.runSpeed) return vx;
  return approach(vx, axis * p.runSpeed, p.airAccel * dt);
}

/** Air dashes per air stint: the base allowance plus any unlocked extra ones. */
export function airDashAllowance(ctx: PlayerContext): number {
  return Math.max(0, ctx.settings.dash.airDashes + ctx.extraAirDashes);
}

/** Hook the aimed anchor if grapple was pressed recently and is still held; tired hands say so ('stamina:denied'). */
export function tryHook(ctx: PlayerContext): boolean {
  const { input } = ctx;
  if (!ctx.aimTarget || !input.isDown('grapple') || !input.hasBuffered('grapple')) return false;
  input.consumeBuffered('grapple');
  if (ctx.stamina?.exhausted) {
    emit(ctx, 'stamina:denied', {});
    return false;
  }
  ctx.anchor = ctx.aimTarget;
  return true;
}
