/**
 * Grapple vine: a chain of Verlet particles pinned at both ends.
 *
 * Particle 0 is pinned to the anchor and the last particle to the player's hand every
 * step; the particles in between fall under gravity, keep their momentum (Verlet) and
 * are pulled back by stretch-only distance constraints, so a slack vine sags and whips
 * while a taut one is straight.
 *
 * The vine is drawn, it does not push the player: the player's own rope constraint
 * lives in SwingingState, so nothing here can add energy to the swing.
 */
import type { RopeConfig } from '../config';
import { clamp, lerp, type Vec2 } from '../core/MathUtils';

export type RopeSettings = Pick<RopeConfig, 'segments' | 'iterations' | 'damping' | 'straightenFrom'>;

// Safety bounds against degenerate DevPanel values, not tuning parameters.
const MIN_SEGMENTS = 1;
const MAX_SEGMENTS = 64;
const MAX_ITERATIONS = 100;

export class VerletRope {
  private x = new Float64Array(0);
  private y = new Float64Array(0);
  /** Verlet previous positions (they carry the particles' velocity). */
  private px = new Float64Array(0);
  private py = new Float64Array(0);
  /** Positions at the start of the last step, for render interpolation only. */
  private rx = new Float64Array(0);
  private ry = new Float64Array(0);
  private restLength = 0;

  constructor(private readonly settings: RopeSettings) {}

  get pointCount(): number {
    return this.x.length;
  }

  /** Total rest length (the vine's length when straight). */
  get length(): number {
    return this.restLength;
  }

  /** Lay the particles at rest on the straight line from `start` to `end`. */
  reset(start: Vec2, end: Vec2, length: number): void {
    const segments = this.segmentSetting();
    const n = segments + 1;
    this.x = new Float64Array(n);
    this.y = new Float64Array(n);
    this.px = new Float64Array(n);
    this.py = new Float64Array(n);
    this.rx = new Float64Array(n);
    this.ry = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / segments;
      this.x[i] = this.px[i] = this.rx[i] = lerp(start.x, end.x, t);
      this.y[i] = this.py[i] = this.ry[i] = lerp(start.y, end.y, t);
    }
    this.restLength = Math.max(length, 0);
  }

  setLength(length: number): void {
    this.restLength = Math.max(length, 0);
  }

  /** Advance one fixed step with the ends pinned to `start` and `end`. */
  step(dt: number, start: Vec2, end: Vec2, gravity: number): void {
    if (this.pointCount !== this.segmentSetting() + 1) {
      const n = this.pointCount;
      this.reset(n > 0 ? this.point(0) : start, n > 0 ? this.point(n - 1) : end, this.restLength);
    }
    const { x, y, px, py } = this;
    this.rx.set(x);
    this.ry.set(y);
    const last = x.length - 1;
    const segments = last;

    // Verlet integration of the free particles.
    const damping = clamp(this.settings.damping, 0, 1);
    const drop = gravity * dt * dt;
    for (let i = 1; i < last; i++) {
      const vx = (x[i]! - px[i]!) * damping;
      const vy = (y[i]! - py[i]!) * damping;
      px[i] = x[i]!;
      py[i] = y[i]!;
      x[i] = x[i]! + vx;
      y[i] = y[i]! + vy + drop;
    }
    pin(x, y, px, py, 0, start);
    pin(x, y, px, py, last, end);

    // Stretch-only constraints: a vine resists pulling, not pushing.
    const rest = this.restLength / segments;
    const iterations = Math.round(clamp(this.settings.iterations, 1, MAX_ITERATIONS));
    for (let k = 0; k < iterations; k++) {
      for (let i = 0; i < last; i++) {
        const dx = x[i + 1]! - x[i]!;
        const dy = y[i + 1]! - y[i]!;
        const d = Math.hypot(dx, dy);
        if (d <= rest || d === 0) continue;
        const wi = i === 0 ? 0 : 1;
        const wj = i + 1 === last ? 0 : 1;
        const w = wi + wj;
        if (w === 0) continue;
        const f = (d - rest) / (d * w);
        x[i] = x[i]! + dx * f * wi;
        y[i] = y[i]! + dy * f * wi;
        x[i + 1] = x[i + 1]! - dx * f * wj;
        y[i + 1] = y[i + 1]! - dy * f * wj;
      }
    }

    // Gauss-Seidel cannot fully straighten a long double-pinned chain in a few passes,
    // so a (nearly) taut vine is blended onto its chord to avoid a bowed "taut" rope.
    const chord = Math.hypot(end.x - start.x, end.y - start.y);
    const from = clamp(this.settings.straightenFrom, 0, 1);
    const tautness = this.restLength > 0 ? chord / this.restLength : 1;
    if (tautness >= from) {
      const blend = from >= 1 ? 1 : clamp((tautness - from) / (1 - from), 0, 1);
      for (let i = 1; i < last; i++) {
        const t = i / segments;
        x[i] = lerp(x[i]!, lerp(start.x, end.x, t), blend);
        y[i] = lerp(y[i]!, lerp(start.y, end.y, t), blend);
      }
    }
  }

  /**
   * A frozen step (hitstop): the vine renders still. Only the render buffer changes, so the
   * particles keep their Verlet velocity and the swing resumes exactly where it stopped.
   */
  hold(): void {
    this.rx.set(this.x);
    this.ry.set(this.y);
  }

  /** Particle `i`, interpolated between the previous and current step by `alpha`. */
  point(i: number, alpha = 1, out: Vec2 = { x: 0, y: 0 }): Vec2 {
    out.x = lerp(this.rx[i]!, this.x[i]!, alpha);
    out.y = lerp(this.ry[i]!, this.y[i]!, alpha);
    return out;
  }

  private segmentSetting(): number {
    return Math.round(clamp(this.settings.segments, MIN_SEGMENTS, MAX_SEGMENTS));
  }
}

function pin(x: Float64Array, y: Float64Array, px: Float64Array, py: Float64Array, i: number, to: Vec2): void {
  px[i] = x[i]!;
  py[i] = y[i]!;
  x[i] = to.x;
  y[i] = to.y;
}
