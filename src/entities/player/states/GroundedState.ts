/**
 * Standing or running on the swamp or a branch.
 *
 * Exits: jump (buffered) -> airborne; down on a branch -> airborne, dropping through it;
 * walking off the surface -> airborne with coyote time; grapple -> swinging.
 */
import { GROUND_ID } from '../../../physics/CollisionSystem';
import type { PlayerContext } from '../PlayerContext';
import type { PlayerState } from '../PlayerStateMachine';
import { feetY, groundControl, moveX, paceOf, setFeetY, tryHook, airDashAllowance } from '../PlayerMotion';

export const GroundedState: PlayerState<PlayerContext> = {
  id: 'grounded',

  enter(ctx) {
    ctx.body.vel.y = 0;
    ctx.coyoteTimer = 0;
    ctx.canCutJump = false;
    ctx.dropThroughId = null;
    ctx.dropThroughTimer = 0;
    ctx.glideCharge = 0;
    ctx.airDashesLeft = airDashAllowance(ctx);
  },

  update(ctx, dt) {
    const { body, input, world } = ctx;
    const p = paceOf(ctx);
    // The dash is an air move: a press on the ground is dropped, not carried into the next jump.
    input.consumeBuffered('dash');
    const axis = input.axisX();
    body.vel.x = groundControl(body.vel.x, axis, p, dt, ctx.grip);
    if (axis !== 0) body.facing = axis;

    if (tryHook(ctx)) return 'swinging';

    if (input.consumeBuffered('jump')) {
      body.vel.y = -p.jumpSpeed;
      body.supportId = null;
      ctx.canCutJump = true;
      moveX(ctx, body.vel.x * dt);
      body.pos.y += body.vel.y * dt;
      return 'airborne';
    }

    if (input.isDown('down') && body.supportId !== null && body.supportId !== GROUND_ID) {
      ctx.dropThroughId = body.supportId;
      ctx.dropThroughTimer = p.dropThroughTime;
      body.supportId = null;
      return 'airborne';
    }

    moveX(ctx, body.vel.x * dt);
    const hit = body.supportId === null ? null : world.support(body.supportId, body.pos.x, feetY(ctx), p.groundSnap);
    if (hit) {
      setFeetY(ctx, hit.y);
      return null;
    }

    body.supportId = null;
    ctx.coyoteTimer = p.coyoteTime;
    return 'airborne';
  },
};
