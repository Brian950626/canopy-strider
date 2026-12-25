/**
 * Weather by altitude (weather.config.json), pure logic; the view draws from its state.
 *
 * - Mountain mist: a band of altitude where fog thickens, fading in and out over `edge`.
 * - High thunderstorm band: rain, a wet sheen on the bark and slippery footing (`grip`
 *   scales the player's ground acceleration and braking), and lightning. Every strike is
 *   preceded by `warningTime` of static (sparks crawling on the trunk) so it can be dodged;
 *   strikes are scheduled from a seeded random stream, so a seed always storms the same way.
 * - Snow in the thin air over the storm: flakes drift with the wind, so they show where it blows.
 * - Gust warning: grass and spores lean toward the wind `lead` seconds ahead, so a gust is
 *   readable before it arrives (`gustTilt`).
 * `mode` forces a weather for testing (DevPanel); 'auto' follows the altitude.
 * Advanced in simulation steps, so lightning freezes with hitstop.
 * Behind the results the storm is only scenery: it looks the same, but warns and strikes nobody.
 */
import type { WeatherConfig } from '../config';
import { clamp, lerp, type Vec2 } from '../core/MathUtils';
import { SeededRandom } from '../core/SeededRandom';
import type { WindSampler } from '../physics/WindField';

export type WeatherMode = 'auto' | 'clear' | 'mist' | 'storm' | 'snow';
export type LightningPhase = 'idle' | 'warning' | 'flash';

/** Lightning only runs once the storm is at least this strong. */

export class WeatherSystem {
  mode: WeatherMode = 'auto';
  /** Static warning started at world x. */
  onWarning: ((x: number) => void) | null = null;
  /** Lightning struck at world x. */
  onStrike: ((x: number) => void) | null = null;
  /** Where the current bolt ends: the branch that took it or the climber it hit; null: in the open. */
  boltTarget: Vec2 | null = null;

  private mistLevel = 0;
  private stormLevel = 0;
  private snowLevel = 0;
  private readonly rng: SeededRandom;
  private wait: number;
  private phaseName: LightningPhase = 'idle';
  private phaseTime = 0;
  private strikeX = 0;
  /** Reused by gustTilt, which runs for every grass blade every frame. */
  private readonly gustScratch = { x: 0, y: 0 };

  constructor(
    private readonly settings: WeatherConfig,
    seed: number,
  ) {
    this.rng = new SeededRandom(seed);
    this.wait = this.nextInterval();
  }

  /** Fog intensity 0..1 (times mist.density when drawn). */
  get mist(): number {
    return this.mistLevel;
  }

  /** Storm intensity 0..1. */
  get storm(): number {
    return this.stormLevel;
  }

  /** Snowfall 0..1. */
  get snow(): number {
    return this.snowLevel;
  }

  /** How hard it is to see, 0..1: whichever weather is thickest. */
  get murk(): number {
    return Math.max(this.mistLevel, this.stormLevel, this.snowLevel);
  }

  /** Ground grip: 1 dry, storm.grip in a full storm. */
  get grip(): number {
    return lerp(1, this.settings.storm.grip, this.stormLevel);
  }

  /** Current lightning phase, its progress 0..1 and the strike x. */
  get lightning(): { phase: LightningPhase; progress: number; x: number } {
    const s = this.settings.storm;
    const length = this.phaseName === 'warning' ? s.warningTime : this.phaseName === 'flash' ? s.flashTime : 1;
    return { phase: this.phaseName, progress: length > 0 ? clamp(this.phaseTime / length, 0, 1) : 1, x: this.strikeX };
  }

  /** `live`: a run is on. Without one the storm goes on, but onWarning and onStrike stay silent. */
  update(dt: number, altitude: number, playerX: number, live = true): void {
    const { mist, storm, snow } = this.settings;
    this.snowLevel = this.mode === 'snow' ? 1 : this.mode === 'auto' ? band(altitude, snow.fromAltitude, snow.toAltitude, snow.edge) : 0;
    switch (this.mode) {
      case 'clear':
      case 'snow':
        this.mistLevel = this.stormLevel = 0;
        break;
      case 'mist':
        this.mistLevel = 1;
        this.stormLevel = 0;
        break;
      case 'storm':
        this.mistLevel = 0;
        this.stormLevel = 1;
        break;
      default:
        this.mistLevel = band(altitude, mist.fromAltitude, mist.toAltitude, mist.edge);
        this.stormLevel = band(altitude, storm.fromAltitude, storm.toAltitude, storm.edge);
    }
    this.updateLightning(dt, playerX, live);
  }

  /** How far grass leans now (radians, + = toward +x): the wind `lead` seconds ahead. */
  gustTilt(wind: WindSampler, x: number, y: number, time: number): number {
    const g = this.settings.gustWarning;
    const ahead = wind.sample(x, y, time + g.lead, this.gustScratch);
    return clamp(ahead.x * g.sensitivity, -g.maxTilt, g.maxTilt);
  }

  /**
   * Move the strike now being warned to `x` (a copper blossom draws it), so the warning column
   * and the bolt both show there. False, and nothing changed, outside a warning.
   */
  redirectStrike(x: number): boolean {
    if (this.phaseName !== 'warning' || !Number.isFinite(x)) return false;
    this.strikeX = x;
    return true;
  }

  /** Cancel any warning or flash and start a fresh wait (respawn, teleport, new world). */
  reset(): void {
    this.phaseName = 'idle';
    this.phaseTime = 0;
    this.wait = this.nextInterval();
  }

  private updateLightning(dt: number, playerX: number, live: boolean): void {
    const s = this.settings.storm;
    if (this.stormLevel < s.lightningThreshold) {
      // A strike cut short still costs a full interval, so leaving and re-entering the storm
      // never fires a new warning straight away.
      if (this.phaseName !== 'idle') this.reset();
      return;
    }
    this.phaseTime += dt;
    switch (this.phaseName) {
      case 'idle':
        this.wait -= dt;
        if (this.wait > 0) return;
        this.phaseName = 'warning';
        this.phaseTime = 0;
        this.strikeX = playerX + this.rng.range(-s.strikeSpread, s.strikeSpread);
        if (live) this.onWarning?.(this.strikeX);
        return;
      case 'warning':
        if (this.phaseTime < s.warningTime) return;
        this.phaseName = 'flash';
        this.phaseTime = 0;
        this.boltTarget = null;
        if (live) this.onStrike?.(this.strikeX);
        return;
      case 'flash':
        if (this.phaseTime < s.flashTime) return;
        this.phaseName = 'idle';
        this.phaseTime = 0;
        this.wait = this.nextInterval();
    }
  }

  private nextInterval(): number {
    const s = this.settings.storm;
    return this.rng.range(Math.min(s.strikeIntervalMin, s.strikeIntervalMax), Math.max(s.strikeIntervalMin, s.strikeIntervalMax));
  }
}

/** 1 inside [from, to], fading over `edge` px centred on each end. */
function band(altitude: number, from: number, to: number, edge: number): number {
  const half = Math.max(edge, 1e-6) / 2;
  return smoothstep(from - half, from + half, altitude) * (1 - smoothstep(to - half, to + half, altitude));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}
