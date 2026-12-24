/**
 * The miasma: the lower edge of the world, which follows the climb up (survival.config.json
 * `killPlane`).
 *
 * - It stays `lag` px under the best altitude of the run; until the climb is that high the swamp
 *   still catches a fall. Classic keeps one lag; in endless mode it shrinks with altitude.
 * - It closes in to `safeGap` under the lowest layer (a branch) that is left above it, so a fall past the
 *   last foothold ends soon instead of in a long drop.
 * - It rises at `riseSpeed` at most and never sinks. The run ends `sinkDepth` under its surface.
 *
 * Pure state; SurvivalSystem steps it. lowestSurface() puts it together with clouds and tide.
 */
import type { KillPlaneConfig } from '../config';
import { clamp, lerp } from '../core/MathUtils';
import type { ClimbMode } from './Difficulty';
import type { FallSurface } from './MistTide';

export class KillPlane {
  /** Its surface; under the swamp at the start. */
  altitude: number;
  private best = 0;

  constructor(private readonly settings: KillPlaneConfig) {
    this.altitude = -this.startDepth;
  }

  private get startDepth(): number {
    return Math.max(this.settings.startDepth, 1);
  }

  /** Over the swamp, so that it can be seen and can end a run. */
  get active(): boolean {
    return this.altitude > 0;
  }

  get killAltitude(): number {
    return this.altitude - Math.max(this.settings.sinkDepth, 0);
  }

  /** How far it stays behind at a best altitude. */
  lag(best: number, mode: ClimbMode): number {
    const s = this.settings;
    if (mode === 'classic') return Math.max(s.classicLag, 0);
    const t = clamp((best - s.endlessFrom) / Math.max(s.endlessTo - s.endlessFrom, 1), 0, 1);
    return Math.max(lerp(s.endlessLagStart, s.endlessLagEnd, t), 0);
  }

  /** One fixed step. `layerAbove` gives the lowest branch over an altitude, or null. */
  update(dt: number, altitude: number, mode: ClimbMode, layerAbove: (altitude: number) => number | null): void {
    this.best = Math.max(this.best, altitude);
    const line = this.best - this.lag(this.best, mode);
    if (line <= -this.startDepth) return;
    const layer = line > 0 ? layerAbove(line) : null;
    // Up to under that branch, but not past the climber when it is still over them (an open gap).
    const gap = Math.max(this.settings.safeGap, 0);
    const target = layer === null ? line : Math.max(line, Math.min(layer, this.best) - gap);
    this.altitude = Math.max(this.altitude, Math.min(target, this.altitude + Math.max(this.settings.riseSpeed, 0) * dt));
  }

  /** A new run, or a teleport (DevPanel) to `best`: wait under the swamp, or where it would be by now. */
  reset(best = 0, mode: ClimbMode = 'classic'): void {
    this.best = Math.max(best, 0);
    this.altitude = Math.max(this.best - this.lag(this.best, mode), -this.startDepth);
  }
}

/** The surface that ends the run first: what is there already (clouds, tide; null: the swamp) or the miasma. */
export function lowestSurface(below: FallSurface | null, plane: KillPlane): FallSurface | null {
  if (!plane.active || (below && below.killAltitude >= plane.killAltitude)) return below;
  return { cause: 'miasma', altitude: Math.max(plane.altitude, below?.altitude ?? -Infinity), killAltitude: plane.killAltitude };
}
