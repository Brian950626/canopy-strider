import type { CameraConfig } from '../config';
import { clamp, lerp } from '../core/MathUtils';

export interface AltitudeBounds {
  min: number;
  max: number;
}

/**
 * Vertical camera, tracked as the altitude at the centre of the screen.
 *
 * It moves only in fixed-step `update()` and is drawn with `renderAltitude(alpha)`, so it
 * doubles as a visual probe of the GameLoop: with interpolation on, auto-pan must look
 * perfectly smooth at any refresh rate. Later milestones will make it follow the player.
 */
export class Camera {
  autoPan = false;

  private previous: number;
  private current: number;
  private direction: 1 | -1 = 1;
  private bounds: AltitudeBounds;

  constructor(
    private readonly settings: Pick<CameraConfig, 'autoPanSpeed'>,
    bounds: AltitudeBounds,
    startAltitude: number,
  ) {
    this.bounds = { ...bounds };
    this.current = this.previous = clamp(startAltitude, bounds.min, bounds.max);
  }

  get altitude(): number {
    return this.current;
  }

  /** Jump without interpolating from the old position. */
  setAltitude(altitude: number): void {
    this.current = this.previous = clamp(altitude, this.bounds.min, this.bounds.max);
  }

  /** Snaps only when the current altitude falls outside the new bounds, so tweaking keeps motion smooth. */
  setBounds(bounds: AltitudeBounds): void {
    this.bounds = { ...bounds };
    const clamped = clamp(this.current, bounds.min, bounds.max);
    if (clamped !== this.current) this.setAltitude(clamped);
  }

  update(dt: number): void {
    this.previous = this.current;
    if (!this.autoPan) return;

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

  renderAltitude(alpha: number): number {
    return lerp(this.previous, this.current, clamp(alpha, 0, 1));
  }
}
