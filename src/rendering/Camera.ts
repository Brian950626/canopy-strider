import type { CameraConfig } from '../config';
import { clamp, lerp } from '../core/MathUtils';

export interface AltitudeBounds {
  min: number;
  max: number;
}

export type CameraSettings = Pick<CameraConfig, 'autoPanSpeed' | 'followSharpness' | 'lookAhead'>;

/**
 * 2D camera: world x and altitude at the centre of the screen.
 *
 * It moves only in fixed-step `update()` and is drawn with `renderX/renderAltitude(alpha)`.
 * Normally it follows a target (the player) with frame-rate independent exponential
 * smoothing, keeping the target `lookAhead` px below the centre so more of the climb
 * above is visible. Auto-pan (DevPanel) overrides following; it bounces between the
 * altitude bounds and doubles as a visual probe of the GameLoop's interpolation.
 */
export class Camera {
  autoPan = false;

  private prevX: number;
  private curX: number;
  private previous: number;
  private current: number;
  private direction: 1 | -1 = 1;
  private bounds: AltitudeBounds;
  private target: { x: number; altitude: number } | null = null;

  constructor(
    private readonly settings: CameraSettings,
    bounds: AltitudeBounds,
    startAltitude: number,
    startX = 0,
  ) {
    this.bounds = { ...bounds };
    this.current = this.previous = clamp(startAltitude, bounds.min, bounds.max);
    this.curX = this.prevX = startX;
  }

  get x(): number {
    return this.curX;
  }

  get altitude(): number {
    return this.current;
  }

  /** Jump without interpolating from the old position. */
  setAltitude(altitude: number): void {
    this.current = this.previous = clamp(altitude, this.bounds.min, this.bounds.max);
  }

  /** Jump in both axes without interpolating (respawn, teleport). */
  setPosition(x: number, altitude: number): void {
    this.curX = this.prevX = x;
    this.setAltitude(altitude);
  }

  /** Point to follow, in world x and altitude; read on every update. */
  setTarget(x: number, altitude: number): void {
    if (this.target) {
      this.target.x = x;
      this.target.altitude = altitude;
    } else {
      this.target = { x, altitude };
    }
  }

  clearTarget(): void {
    this.target = null;
  }

  /** Snaps only when the current altitude falls outside the new bounds, so tweaking keeps motion smooth. */
  setBounds(bounds: AltitudeBounds): void {
    this.bounds = { ...bounds };
    const clamped = clamp(this.current, bounds.min, bounds.max);
    if (clamped !== this.current) this.setAltitude(clamped);
  }

  update(dt: number): void {
    this.previous = this.current;
    this.prevX = this.curX;
    if (this.autoPan) this.pan(dt);
    else if (this.target) this.follow(dt, this.target);
  }

  /** A frozen step (hitstop): nothing moves, so the previous pose becomes the current one. */
  hold(): void {
    this.previous = this.current;
    this.prevX = this.curX;
  }

  renderX(alpha: number): number {
    return lerp(this.prevX, this.curX, clamp(alpha, 0, 1));
  }

  renderAltitude(alpha: number): number {
    return lerp(this.previous, this.current, clamp(alpha, 0, 1));
  }

  private follow(dt: number, target: { x: number; altitude: number }): void {
    const k = 1 - Math.exp(-Math.max(this.settings.followSharpness, 0) * dt);
    this.curX += (target.x - this.curX) * k;
    const goal = target.altitude + this.settings.lookAhead;
    this.current = clamp(this.current + (goal - this.current) * k, this.bounds.min, this.bounds.max);
  }

  private pan(dt: number): void {
    const { min, max } = this.bounds;
    let next = this.current + this.direction * this.settings.autoPanSpeed * dt;
    if (next >= max) {
      next = max - (next - max);
      this.direction = -1;
    } else if (next <= min) {
      next = min + (min - next);
      this.direction = 1;
    }
    this.current = clamp(next, min, max);
  }
}
