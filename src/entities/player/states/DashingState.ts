/**
 * Air dash: a short, straight burst powered by wind energy.
 *
 * Entered from Airborne or Gliding (see tryDash) on the step a buffered dash is accepted;
 * that step only sets the dash up (a one-frame wind-up, like hooking the vine), the next
 * steps move. Direction: the held movement keys as an 8-way vector; with none held, toward
 * the cursor once the pointer has been used and is off the player; otherwise the way the
 * player faces.
 *
 * The dash moves at a constant `dash.speed` for `dash.duration` (gravity scaled by
 * `dash.gravityScale`), then keeps `exitSpeedScale` of its velocity. That same cut applies
 * when the dash is cancelled into a swing, so the vine never inherits the full dash speed.
 * Only a dash with a downward component can land on branches (a level dash passes through
 * the foliage); landing during a dash is reported as an impact. Reaching the edge of the
 * swamp ends it.
 */
import type { PlayerContext } from '../PlayerContext';
import type { PlayerState } from '../PlayerStateMachine';
import { emit, feetOf, landFrom, moveX, tryHook } from '../PlayerMotion';

/** Absorbs float error when counting the dash's fixed steps. */
const EPSILON = 1e-9;
/** Below this horizontal share of the direction the facing is left unchanged. */
const FACING_SHARE = 1e-3;

function leave(ctx: PlayerContext): void {
  const scale = ctx.settings.dash.exitSpeedScale;
  ctx.body.vel.x *= scale;
  ctx.body.vel.y *= scale;
  ctx.dashTimer = 0;
}

export const DashingState: PlayerState<PlayerContext> = {
  id: 'dashing',

  enter(ctx) {
    const { body, input, energy } = ctx;
    const d = ctx.settings.dash;
    const dir = ctx.dashDir;

    const ax = input.axisX();
    const ay = input.axisY();
    const toAimX = ctx.aim.x - body.pos.x;
    const toAimY = ctx.aim.y - body.pos.y;
    const toAim = Math.hypot(toAimX, toAimY);
    if (ax !== 0 || ay !== 0) {
      const len = Math.hypot(ax, ay);
      dir.x = ax / len;
      dir.y = ay / len;
    } else if (input.pointerActive() && toAim > ctx.settings.player.width / 2) {
      dir.x = toAimX / toAim;
      dir.y = toAimY / toAim;
    } else {
      dir.x = body.facing;
      dir.y = 0;
    }
    if (Math.abs(dir.x) > FACING_SHARE) body.facing = dir.x > 0 ? 1 : -1;

    energy.spendDash(d.cooldown);
    if (ctx.settings.stamina) ctx.stamina?.spend(ctx.settings.stamina.dashCost * ctx.mods.drain);
    ctx.airDashesLeft = Math.max(ctx.airDashesLeft - 1, 0);
    ctx.dashTimer = Math.max(d.duration, 0);
    body.vel.x = dir.x * d.speed;
    body.vel.y = dir.y * d.speed;
    body.supportId = null;
    ctx.coyoteTimer = 0;
    ctx.canCutJump = false;
    ctx.glideCharge = 0;
    emit(ctx, 'dash:start', { x: body.pos.x, y: body.pos.y, dirX: dir.x, dirY: dir.y });
  },

  update(ctx, dt) {
    const { body } = ctx;
    if (tryHook(ctx)) {
      leave(ctx);
      return 'swinging';
    }

    body.vel.y += ctx.settings.player.gravity * ctx.settings.dash.gravityScale * dt;
    const before = feetOf(ctx);
    const stopped = moveX(ctx, body.vel.x * dt);
    body.pos.y += body.vel.y * dt;

    if (body.vel.y > 0 && landFrom(ctx, before, dt)) {
      if (ctx.landing) ctx.landing.fromDash = true;
      leave(ctx); // a dash that lands keeps only exitSpeedScale too
      return 'grounded';
    }

    ctx.dashTimer -= dt;
    if (ctx.dashTimer <= EPSILON || stopped) {
      leave(ctx);
      return 'airborne';
    }
    return null;
  },
};
