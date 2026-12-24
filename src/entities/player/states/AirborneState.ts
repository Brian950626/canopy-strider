/**
 * Jumping, falling, or flying after letting go of the vine.
 *
 * Gravity is stronger on the way down (fallGravityScale) for a snappier arc; letting go
 * of jump while rising cuts the jump (variable height); a jump still works for
 * coyoteTime after walking off a ledge. Exits: landing -> grounded, grapple -> swinging.
 */
import type { PlayerContext } from '../PlayerContext';
import type { PlayerState } from '../PlayerStateMachine';
import { airControl, feetOf, landFrom, moveX, paceOf, tryDash, tryHook } from '../PlayerMotion';

/** Absorbs float error when counting fixed steps of deploy charge. */
const DEPLOY_EPSILON = 1e-9;

export const AirborneState: PlayerState<PlayerContext> = {
  id: 'airborne',

  enter(ctx) {
    ctx.body.supportId = null;
    ctx.glideCharge = 0;
  },

  update(ctx, dt) {
    const { body, input } = ctx;
    const p = paceOf(ctx);

    // Read before ticking down, so coyoteTime is the full window (even if shorter than a step).
    const coyote = ctx.coyoteTimer > 0;
    ctx.coyoteTimer = Math.max(ctx.coyoteTimer - dt, 0);

    const axis = input.axisX();
    body.vel.x = airControl(body.vel.x, axis, p, dt);
    if (axis !== 0) body.facing = axis;

    if (tryHook(ctx)) return 'swinging';
    if (tryDash(ctx)) return 'dashing';

    // Only spend the buffered jump when it can be used; otherwise keep it for landing.
    if (coyote && input.consumeBuffered('jump')) {
      body.vel.y = -p.jumpSpeed;
      ctx.coyoteTimer = 0;
      ctx.canCutJump = true;
    }

    if (ctx.canCutJump) {
      if (body.vel.y >= 0) ctx.canCutJump = false;
      else if (!input.isDown('jump')) {
        body.vel.y *= p.jumpCutMultiplier;
        ctx.canCutJump = false;
      }
    }

    // Glider: jump held for deployDelay, except during the rise of a held jump (canCutJump).
    // It may open while still rising after letting go of the vine, so the launch speed is
    // turned into height. The delay keeps a jump pressed just before landing a buffered jump.
    let deploy = false;
    if (input.isDown('jump') && !ctx.canCutJump && !ctx.stamina?.exhausted) {
      ctx.glideCharge += dt;
      deploy = ctx.glideCharge >= ctx.settings.glide.deployDelay - DEPLOY_EPSILON;
    } else {
      ctx.glideCharge = 0;
    }

    const gravity = p.gravity * (body.vel.y > 0 ? p.fallGravityScale : 1);
    body.vel.y = Math.min(body.vel.y + gravity * dt, p.maxFallSpeed);

    const before = feetOf(ctx);
    moveX(ctx, body.vel.x * dt);
    body.pos.y += body.vel.y * dt;

    if (landFrom(ctx, before, dt)) return 'grounded';
    // The glider opens after this step's movement, so the player never stalls a frame.
    return deploy ? 'gliding' : null;
  },
};
