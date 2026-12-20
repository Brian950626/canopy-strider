/**
 * Hanging from the grapple vine: momentum swinging.
 *
 * The vine is a one-sided spring-damper along the line to the anchor: it pulls when
 * stretched past its length and does nothing when slack. Its force is always central,
 * so it never changes the player's angular momentum about the anchor. That is what makes
 * the swing feel right:
 *   - a free swing keeps its energy (no position projection eating speed each step);
 *   - reeling in (up) shortens the radius and speeds the swing up, as on a real swing.
 *
 * Integration is semi-implicit Euler over `swing.substeps` sub-steps of h = dt / n.
 * `swing.tension` in (0, 1] sets the spring's angular frequency to tension / h, so 1 is
 * as stiff as the step allows (a fraction of a pixel of stretch) and lower values give a
 * stretchy, bouncy vine. The radial damping (`stretchDamping`, a damping ratio) is
 * solved implicitly, so it is stable for any value.
 *
 * One-way branches are ignored while swinging (the player swings through foliage);
 * the swamp stays solid. Exits: letting go of the button or pressing jump.
 */
import { clamp } from '../../../core/MathUtils';
import { GROUND_ID } from '../../../physics/CollisionSystem';
import type { PlayerContext } from '../PlayerContext';
import type { PlayerState } from '../PlayerStateMachine';
import { feetY, groundControl, moveX, setFeetY, airDashAllowance } from '../PlayerMotion';

// Safety bounds against degenerate DevPanel values, not tuning parameters.
const MIN_TENSION = 0.01;
const MAX_SUBSTEPS = 16;
/** Below this distance from the anchor the rope direction is undefined. */
const MIN_RADIUS = 1e-6;

export const SwingingState: PlayerState<PlayerContext> = {
  id: 'swinging',

  enter(ctx) {
    const { body, anchor } = ctx;
    if (!anchor) return;
    ctx.ropeLength = Math.max(Math.hypot(body.pos.x - anchor.x, body.pos.y - anchor.y), MIN_RADIUS);
    ctx.rope.reset(anchor, body.pos, ctx.ropeLength);
    // A jump pressed before hooking must not fire later, when letting go on the swamp.
    ctx.input.consumeBuffered('jump');
    // Hooking a vine refreshes the air dash; wind energy still limits how often it can be used.
    ctx.airDashesLeft = airDashAllowance(ctx);
    ctx.coyoteTimer = 0;
    ctx.canCutJump = false;
    ctx.dropThroughId = null;
    ctx.dropThroughTimer = 0;
  },

  update(ctx, dt) {
    const { body, input, world, anchor } = ctx;
    if (!anchor) return 'airborne';
    const jumped = input.wasPressed('jump');
    if (jumped) input.consumeBuffered('jump');
    // A release edge counts even if the button was pressed again in the same step.
    if (jumped || input.wasReleased('grapple') || !input.isDown('grapple')) return body.supportId === GROUND_ID ? 'grounded' : 'airborne';

    const p = ctx.settings.player;
    const s = ctx.settings.swing;
    const n = Math.round(clamp(s.substeps, 1, MAX_SUBSTEPS));
    const h = dt / n;
    const tension = clamp(s.tension, MIN_TENSION, 1);
    const stiffness = (tension / h) ** 2;
    const damping = 2 * Math.max(s.stretchDamping, 0) * (tension / h);
    const axis = input.axisX();
    const reel = input.axisY(); // -1 = up = reel in
    const minLength = Math.min(s.minLength, ctx.ropeLength);
    const maxLength = Math.max(s.maxLength, ctx.ropeLength);
    const gravity = p.gravity * s.gravityScale;
    if (axis !== 0) body.facing = axis;

    let length = ctx.ropeLength;
    for (let i = 0; i < n; i++) {
      const lengthBefore = length;
      if (reel < 0) length = Math.max(length - s.reelSpeed * h, minLength);
      else if (reel > 0) length = Math.min(length + s.reelSpeed * h, maxLength);
      // The actual change, so the substep that reaches a limit does not pull at full reel speed.
      const lengthRate = (length - lengthBefore) / h;

      // External forces: running on the swamp, or pumping in the air; gravity; drag.
      if (body.supportId === GROUND_ID) body.vel.x = groundControl(body.vel.x, axis, p, h, ctx.grip);
      else body.vel.x += s.pumpAccel * axis * h;
      body.vel.y += gravity * h;
      const keep = Math.max(1 - s.drag * h, 0);
      body.vel.x *= keep;
      body.vel.y *= keep;

      // Vine: one-sided spring with implicit damping, along the anchor line only.
      const dx = body.pos.x - anchor.x;
      const dy = body.pos.y - anchor.y;
      const r = Math.hypot(dx, dy);
      if (r > length && r > MIN_RADIUS) {
        const nx = dx / r;
        const ny = dy / r;
        const radial = body.vel.x * nx + body.vel.y * ny;
        const next = (radial - stiffness * (r - length) * h + damping * lengthRate * h) / (1 + damping * h);
        body.vel.x += nx * (next - radial);
        body.vel.y += ny * (next - radial);
      }

      const speed = Math.hypot(body.vel.x, body.vel.y);
      if (speed > s.maxSpeed && speed > 0) {
        body.vel.x *= s.maxSpeed / speed;
        body.vel.y *= s.maxSpeed / speed;
      }

      moveX(ctx, body.vel.x * h);
      body.pos.y += body.vel.y * h;

      // The swamp is solid even while swinging.
      const ground = world.surfaceY(GROUND_ID, body.pos.x);
      if (ground !== null && feetY(ctx) >= ground) {
        setFeetY(ctx, ground);
        body.vel.y = Math.min(body.vel.y, 0);
        body.supportId = GROUND_ID;
      } else {
        body.supportId = null;
      }
    }
    ctx.ropeLength = length;
    return null;
  },

  exit(ctx) {
    ctx.anchor = null;
  },
};
