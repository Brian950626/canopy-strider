/**
 * The rising mist tide of an endless run (world.config.json `endless.tide`, read live): an
 * optional second floor that climbs after the player, so resting costs height. Off, endless mode
 * is a pure climb.
 *
 * - It starts at `startAltitude` (under the swamp) and holds for `delay` s of the climb clock.
 * - Then it rises at `startSpeed`, gaining `acceleration` every second up to `maxSpeed`.
 * - More than `maxLag` px below the best altitude it closes in at `catchUpSpeed` instead (0 = no
 *   such limit), so it stays a threat to a fast climber too, but never jumps onto one who fell
 *   back. It never sinks back.
 *
 * fallSurface() is the one rule for what lies below: the cloud floor and the tide together, and
 * the line under which the run ends. Pure state; main.ts steps and draws it.
 */
import type { TideConfig } from '../config';

export class MistTide {
  /** Whether this run has a tide at all. */
  active = false;
  /** The tide's surface; -Infinity in a run without one. */
  altitude = -Infinity;
  /** Climb time so far (s). */
  private time = 0;

  constructor(private readonly settings: TideConfig) {}

  /** Rise speed now (px/s): 0 while it holds, or without a tide. */
  get speed(): number {
    const s = this.settings;
    const rising = this.time - Math.max(s.delay, 0);
    if (!this.active || rising <= 0) return 0;
    return Math.max(Math.min(s.startSpeed + s.acceleration * rising, s.maxSpeed), 0);
  }

  /** How far under the surface the run ends (px). */
  get sinkDepth(): number {
    return Math.max(this.settings.sinkDepth, 0);
  }

  /** A new run, with or without a tide. */
  reset(active: boolean): void {
    this.active = active;
    this.altitude = active ? this.settings.startAltitude : -Infinity;
    this.time = 0;
  }

  /** One fixed step; `running` is the climb clock, `best` the highest altitude this run. */
  update(dt: number, running: boolean, best: number): void {
    if (!this.active || !running) return;
    this.time += Math.max(dt, 0);
    if (this.time <= Math.max(this.settings.delay, 0)) return;
    const step = Math.max(dt, 0);
    const { maxLag, catchUpSpeed } = this.settings;
    const risen = this.altitude + this.speed * step;
    const chased = maxLag > 0 ? Math.min(best - maxLag, this.altitude + Math.max(catchUpSpeed, 0) * step) : -Infinity;
    this.altitude = Math.max(risen, chased);
  }
}

/** What an endless climber falls into, and the altitude under which the run ends. */
export interface FallSurface {
  /** What ends the run first; miasma: see KillPlane. */
  cause: 'clouds' | 'tide' | 'miasma';
  /** The higher surface of the two. */
  altitude: number;
  killAltitude: number;
}

/**
 * The cloud floor (`cloudFloor`; null while the swamp is there) and the tide as one: the higher
 * surface and the higher line, so the line never jumps or drops as the tide passes the clouds.
 * Null when there is neither: the swamp itself catches the climber.
 */
export function fallSurface(cloudFloor: number | null, floorDepth: number, tide: MistTide): FallSurface | null {
  if (!tide.active && cloudFloor === null) return null;
  const floor = cloudFloor ?? -Infinity;
  const cloudLine = floor - Math.max(floorDepth, 0);
  const tideLine = tide.altitude - tide.sinkDepth; // -Infinity without a tide
  const altitude = Math.max(floor, tide.altitude);
  return tideLine > cloudLine ? { cause: 'tide', altitude, killAltitude: tideLine } : { cause: 'clouds', altitude, killAltitude: cloudLine };
}
