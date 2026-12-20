/**
 * Small movement helpers shared by the player states.
 */
import type { PlayerConfig } from '../../config';
import type { Vec2 } from '../../core/MathUtils';
import type { PlayerContext } from './PlayerContext';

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
  setFeetY(ctx, hit.y);
  body.vel.y = 0;
  body.supportId = hit.id;
  return true;
}

/** Move horizontally by `dx`, stopping dead at the edge of the swamp. */
export function moveX(ctx: PlayerContext, dx: number): void {
  const { body, world } = ctx;
  const next = body.pos.x + dx;
  const clamped = world.clampX(next);
  if (clamped !== next) body.vel.x = 0;
  body.pos.x = clamped;
}

/** Running on a surface: accelerate toward runSpeed, brake harder when turning or idle. */
export function groundControl(vx: number, axis: number, p: PlayerConfig, dt: number): number {
  if (axis === 0) return approach(vx, 0, p.groundDecel * dt);
  const rate = vx * axis < 0 || Math.abs(vx) > p.runSpeed ? p.groundDecel : p.groundAccel;
  return approach(vx, axis * p.runSpeed, rate * dt);
}

/** Steering in the air: never brakes a launch that is faster than running in the held direction. */
export function airControl(vx: number, axis: number, p: PlayerConfig, dt: number): number {
  if (axis === 0) return approach(vx, 0, p.airDecel * dt);
  if (vx * axis >= p.runSpeed) return vx;
  return approach(vx, axis * p.runSpeed, p.airAccel * dt);
}

/** Hook the aimed anchor if grapple was pressed recently and is still held. */
export function tryHook(ctx: PlayerContext): boolean {
  const { input } = ctx;
  if (!ctx.aimTarget || !input.isDown('grapple') || !input.hasBuffered('grapple')) return false;
  input.consumeBuffered('grapple');
  ctx.anchor = ctx.aimTarget;
  return true;
}
