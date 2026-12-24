/**
 * Gliding: the wind-walker's glider is open while jump is held.
 *
 * The wing works on the airflow, the velocity relative to the wind (WindField):
 *   - Lift is perpendicular to the airflow, on the upward side, so it does no work: it only
 *     turns the flight path. Its size grows with airspeed times horizontal airspeed, so a
 *     fast horizontal launch (a swing release) is bent upward and its horizontal kinetic
 *     energy becomes height. It is applied as an exact rotation, so it can never add speed.
 *   - Drag slows the airflow (solved implicitly, stable at any speed). Once the airflow
 *     descends steeper than `stallAngle` the wing stalls and `stallDrag` fades in, so
 *     dropping straight down turns the glider into a parachute.
 * With no input the glider settles into a shallow glide (about 6.6 degrees with the default
 * values); steerAccel is kept below cruise drag, so holding a direction cannot climb in
 * still air. Rising needs speed or a thermal.
 *
 * Exits: jump released -> airborne, landing -> grounded, grapple -> swinging.
 */
import type { GlideConfig } from '../../../config';
import { DEG_TO_RAD, clamp, type Vec2 } from '../../../core/MathUtils';
import type { PlayerContext } from '../PlayerContext';
import type { PlayerState } from '../PlayerStateMachine';
import { feetOf, landFrom, moveX, tryDash, tryHook } from '../PlayerMotion';

// Safety bounds against degenerate DevPanel values, not tuning parameters.
const MAX_SUBSTEPS = 16;
/** Below this airspeed (px/s) the airflow direction is undefined: no lift or drag. */
const MIN_AIRSPEED = 1e-4;
/** Below this horizontal speed (px/s) the glider keeps facing the same way. */
const FACING_SPEED = 1;

const wind: Vec2 = { x: 0, y: 0 };

/**
 * Turn and slow `vel` by one substep `h` of airflow against `windVel` (both px/s).
 * Exported for unit tests.
 */
export function applyAirflow(vel: Vec2, windVel: Vec2, g: GlideConfig, h: number): void {
  const rx = vel.x - windVel.x;
  const ry = vel.y - windVel.y;
  const speed = Math.hypot(rx, ry);
  if (speed < MIN_AIRSPEED) return;
  const dx = rx / speed;
  const dy = ry / speed;

  // Lift: rotate the airflow toward its upward perpendicular at rate L / speed. Lift
  // vanishes at vertical, so a climb is never turned past straight up (no left-right chatter
  // across vertical when a long step and a strong wing would overshoot).
  const turnRate = Math.min(g.liftCoefficient * Math.abs(rx), Math.max(g.maxLift, 0) / speed);
  let angle = turnRate * h;
  if (dy < 0) angle = Math.min(angle, Math.atan2(Math.abs(dx), -dy));
  const lx = dx >= 0 ? dy : -dy;
  const ly = dx >= 0 ? -dx : dx;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const ndx = dx * c + lx * s;
  const ndy = dy * c + ly * s;

  // Drag, with stall drag fading in for airflow descending steeper than stallAngle.
  const stallSin = Math.sin(clamp(g.stallAngle, 0, 89) * DEG_TO_RAD);
  const stall = dy > stallSin ? ((dy - stallSin) / (1 - stallSin)) ** 2 : 0;
  const dragCoefficient = Math.max(g.drag + g.stallDrag * stall, 0);
  const slowed = speed / (1 + dragCoefficient * speed * h);

  vel.x = windVel.x + ndx * slowed;
  vel.y = windVel.y + ndy * slowed;
}

export const GlidingState: PlayerState<PlayerContext> = {
  id: 'gliding',

  enter(ctx) {
    // The press that opened the glider is spent; it must not jump on landing.
    ctx.input.consumeBuffered('jump');
    ctx.coyoteTimer = 0;
    ctx.canCutJump = false;
    ctx.glideCharge = 0;
    ctx.body.supportId = null;
  },

  update(ctx, dt) {
    const { body, input } = ctx;
    if (tryHook(ctx)) return 'swinging';
    if (tryDash(ctx)) return 'dashing';
    // Letting go of jump folds the glider after this step, so the player never stalls a frame.
    const folding = !input.isDown('jump');

    const g = ctx.settings.glide;
    const gravity = ctx.settings.player.gravity * g.gravityScale;
    const n = Math.round(clamp(g.substeps, 1, MAX_SUBSTEPS));
    const h = dt / n;
    const axis = input.axisX();
    const before = feetOf(ctx);

    // Half of the steering and gravity, both relative to the air.
    const kick = (t: number) => {
      if (axis !== 0) {
        const airX = body.vel.x - wind.x;
        if (airX * axis < 0) {
          // Pushing against the airflow brakes hard (to turn around), but only down to still air.
          const braked = airX + axis * g.turnAccel * t;
          body.vel.x = wind.x + (braked * axis > 0 ? 0 : braked);
        } else {
          // Weak: kept below cruise drag, so steering alone can never climb.
          body.vel.x += axis * g.steerAccel * t;
        }
      }
      body.vel.y += gravity * t;
    };
    const drift = (t: number) => {
      moveX(ctx, body.vel.x * t);
      body.pos.y += body.vel.y * t;
    };

    // Symmetric (Strang) splitting: drift, kick, lift and drag, kick, drift. Lift then turns a
    // velocity gravity has only half bent, so steady flight keeps its speed exactly; applying
    // all of gravity first and then rotating would gain (g*h)^2 / 2 of energy every substep.
    for (let i = 0; i < n; i++) {
      drift(h / 2);
      ctx.wind.sample(body.pos.x, body.pos.y, ctx.time + (i + 0.5) * h, wind);
      wind.x += ctx.mods.glideX;
      wind.y += ctx.mods.glideY;
      kick(h / 2);
      applyAirflow(body.vel, wind, g, h);
      kick(h / 2);
      drift(h / 2);
    }
    if (Math.abs(body.vel.x) > FACING_SPEED) body.facing = body.vel.x > 0 ? 1 : -1;

    if (landFrom(ctx, before, dt)) return 'grounded';
    return folding ? 'airborne' : null;
  },
};
