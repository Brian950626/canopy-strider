/**
 * Wind: Perlin-noise gusts plus seeded thermal updraft columns.
 *
 * - Gusts: a steady breeze `baseX` plus two Perlin noise lanes that drift with time, so
 *   wind changes smoothly over space and time (vertical gusts are a fraction of horizontal).
 * - Thermals: rising columns placed every `thermalSpacing` px of altitude around the trunk.
 *   Upward speed is strongest at the core, (1 - (dx/r)^2)^2 across the column, fades in and
 *   out with a smoothstep at both ends, and pulses with noise (never below zero). A rolling
 *   horizontal swirl, sin(2*pi*alt/wavelength - t*speed), makes the column feel like eddies.
 *   Overlapping columns take the strongest, they do not add up.
 *
 * Velocities are px/s in world space (y down: a thermal blows with negative y). Sample with
 * simulation time so the field is deterministic and freezes during hitstop.
 */
import type { WindConfig } from '../config';
import { TAU, clamp, type Vec2 } from '../core/MathUtils';
import { PerlinNoise } from '../core/PerlinNoise';
import { SeededRandom } from '../core/SeededRandom';

export interface WindSampler {
  sample(x: number, y: number, time: number, out?: Vec2): Vec2;
  /** Upward speed of the thermals alone (no gusts), px/s, >= 0. */
  thermalLift(x: number, y: number, time: number): number;
}

/** No wind at all (tests, or a world without wind). */
export const CALM_WIND: WindSampler = {
  sample(_x, _y, _time, out = { x: 0, y: 0 }) {
    out.x = out.y = 0;
    return out;
  },
  thermalLift: () => 0,
};

export interface WindLayout {
  groundY: number;
  /** Highest altitude that gets thermals (the tree's height). */
  topAltitude: number;
  /** Trunk centre x at an altitude; thermals are placed around it. */
  trunkX(altitude: number): number;
}

export interface Thermal {
  x: number;
  baseAltitude: number;
  height: number;
  radius: number;
  /** Upward speed at the core, px/s. */
  strength: number;
  /** Noise lane for this column's pulse. */
  phase: number;
}

// Safety floors against degenerate DevPanel values, not tuning parameters.
const MIN_SPACING = 20;
const MIN_RADIUS = 1;
const MIN_FADE = 1e-6;
/** Second gust lane offset, so horizontal and vertical gusts are independent. */
const GUST_LANE = 71.37;
/** Decorrelates the noise from the thermal placement stream. */
const NOISE_SALT = 0x77a1d;

export class WindField implements WindSampler {
  private columns: Thermal[] = [];
  private groundY = 0;
  private noise: PerlinNoise;

  constructor(
    private readonly settings: WindConfig,
    seed: number,
    layout: WindLayout,
  ) {
    this.noise = new PerlinNoise(seed ^ NOISE_SALT);
    this.rebuild(seed, layout);
  }

  get thermals(): readonly Thermal[] {
    return this.columns;
  }

  /** Re-place the thermals (new seed, regenerated tree, or edited thermal settings). */
  rebuild(seed: number, layout: WindLayout): void {
    const w = this.settings;
    const rng = new SeededRandom(seed);
    this.noise = new PerlinNoise(seed ^ NOISE_SALT);
    this.groundY = layout.groundY;
    this.columns = [];
    const spacing = Math.max(w.thermalSpacing, MIN_SPACING);
    for (let i = 0; w.thermalStartAltitude + i * spacing < layout.topAltitude; i++) {
      const baseAltitude = w.thermalStartAltitude + i * spacing;
      // Draw every number each time so one column never shifts the others.
      const radius = Math.max(range(rng, w.thermalRadiusMin, w.thermalRadiusMax), MIN_RADIUS);
      const height = Math.max(range(rng, w.thermalHeightMin, w.thermalHeightMax), 0);
      const strength = Math.max(range(rng, w.thermalStrengthMin, w.thermalStrengthMax), 0);
      const offset = rng.range(-1, 1) * Math.max(w.thermalSpread, 0);
      const phase = rng.range(0, 1000) + 0.5;
      const x = layout.trunkX(baseAltitude + height / 2) + offset;
      this.columns.push({ x, baseAltitude, height, radius, strength, phase });
    }
  }

  sample(x: number, y: number, time: number, out: Vec2 = { x: 0, y: 0 }): Vec2 {
    const w = this.settings;
    const gx = x * w.gustScale + time * w.gustSpeed;
    const gy = y * w.gustScale;
    out.x = w.baseX + w.gustStrength * this.noise.noise2(gx, gy);
    out.y = w.gustStrength * w.gustVertical * this.noise.noise2(gx + GUST_LANE, gy + GUST_LANE);

    const { updraft, swirlEnvelope } = this.thermalsAt(x, y, time);
    out.y -= updraft;
    if (swirlEnvelope > 0) {
      const altitude = this.groundY - y;
      const wave = Math.sin((TAU * altitude) / Math.max(w.swirlWavelength, MIN_SPACING) - time * w.swirlSpeed);
      out.x += w.swirlStrength * wave * swirlEnvelope;
    }
    return out;
  }

  thermalLift(x: number, y: number, time: number): number {
    return this.thermalsAt(x, y, time).updraft;
  }

  private thermalsAt(x: number, y: number, time: number): { updraft: number; swirlEnvelope: number } {
    const w = this.settings;
    const altitude = this.groundY - y;
    let updraft = 0;
    // The swirl follows the strongest column envelope. Taking the max of continuous envelopes
    // (not the swirl of whichever column wins) keeps the field continuous where columns
    // overlap, and scaling by the pulse fades it out instead of cutting it off.
    let swirlEnvelope = 0;
    for (const t of this.columns) {
      if (altitude < t.baseAltitude || altitude > t.baseAltitude + t.height) continue;
      const u = (x - t.x) / t.radius;
      if (u <= -1 || u >= 1) continue;
      const across = (1 - u * u) * (1 - u * u);
      const fadeLength = Math.max(w.thermalEdgeFade * t.height, MIN_FADE);
      const along =
        smoothstep(0, fadeLength, altitude - t.baseAltitude) * smoothstep(0, fadeLength, t.baseAltitude + t.height - altitude);
      const pulse = Math.max(0, 1 + w.thermalPulse * this.noise.noise2(time * w.thermalPulseSpeed, t.phase));
      const envelope = across * along * pulse;
      updraft = Math.max(updraft, t.strength * envelope);
      swirlEnvelope = Math.max(swirlEnvelope, envelope);
    }
    return { updraft, swirlEnvelope };
  }
}

function range(rng: SeededRandom, a: number, b: number): number {
  return rng.range(Math.min(a, b), Math.max(a, b));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}
