/**
 * Jumping, falling, or flying after letting go of the vine.
 *
 * Gravity is stronger on the way down (fallGravityScale) for a snappier arc; letting go
 * of jump while rising cuts the jump (variable height); a jump still works for
 * coyoteTime after walking off a ledge. Exits: landing -> grounded, grapple -> swinging.
 */
import type { PlayerContext } from '../PlayerContext';
import type { PlayerState } from '../PlayerStateMachine';
import { airControl, feetOf, moveX, setFeetY, tryHook } from '../PlayerMotion';

export const AirborneState: PlayerState<PlayerContext> = {
  id: 'airborne',

  enter(ctx) {
    ctx.body.supportId = null;
  },

  update(ctx, dt) {
    const { body, input, world } = ctx;
    const p = ctx.settings.player;

    // Read before ticking down, so coyoteTime is the full window (even if shorter than a step).
    const coyote = ctx.coyoteTimer > 0;
    ctx.coyoteTimer = Math.max(ctx.coyoteTimer - dt, 0);

    const axis = input.axisX();
    body.vel.x = airControl(body.vel.x, axis, p, dt);
    if (axis !== 0) body.facing = axis;

    if (tryHook(ctx)) return 'swinging';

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

    const gravity = p.gravity * (body.vel.y > 0 ? p.fallGravityScale : 1);
    body.vel.y = Math.min(body.vel.y + gravity * dt, p.maxFallSpeed);

    const before = feetOf(ctx);
    moveX(ctx, body.vel.x * dt);
    body.pos.y += body.vel.y * dt;

    const hit = world.landing(before, feetOf(ctx), ctx.dropThroughId ?? undefined);
    // Tick the drop-through window after the landing test, so even a 0 s window skips the
    // branch for the first step and the branch is never ignored for longer than asked.
    if (ctx.dropThroughId !== null) {
      ctx.dropThroughTimer -= dt;
      if (ctx.dropThroughTimer <= 0) {
        ctx.dropThroughId = null;
        ctx.dropThroughTimer = 0;
      }
    }
    if (!hit) return null;
    setFeetY(ctx, hit.y);
    body.vel.y = 0;
    body.supportId = hit.id;
    return 'grounded';
  },
};
