/**
 * Game feel: hitstop, screen shake and afterimage trails. Pure logic, no Pixi, so it is
 * tested in Node; main.ts applies it to the loop and PlayerRenderer draws the ghosts.
 *
 * - Hitstop is counted in fixed steps: while frozen, main.ts skips the whole step (input
 *   stays queued for the next real step) and holds every rendered pose still.
 * - Screen shake uses the "trauma" model: hits add trauma (capped at 1), it decays per
 *   real second, and the offset is trauma^2 * shakeMaxOffset * smooth Perlin noise. It is
 *   applied to the drawn world only, never to the simulation camera or the aim.
 * - Afterimages are sampled in simulation time while the player is fast and fade out.
 */
import type { JuiceConfig } from '../config';
import type { EventBus } from '../core/EventBus';
import type { GameEvents } from '../core/GameEvents';
import type { Vec2 } from '../core/MathUtils';
import { PerlinNoise } from '../core/PerlinNoise';

export interface Ghost {
  x: number;
  y: number;
  /** Seconds since the ghost was left behind. */
  age: number;
  facing: -1 | 1;
}

/** Absorbs float error when counting fixed steps and lifetimes. */
const EPSILON = 1e-9;
/** Second noise lane for the y offset, so x and y shake independently. */
const SHAKE_LANE_Y = 57.31;
/** Keeps the noise lanes off the integer lattice, where Perlin noise is always 0. */
const SHAKE_LANE_X = 0.5;

export class JuicyEffects {
  private freezeLeft = 0;
  private traumaLevel = 0;
  /** Real seconds, advanced by updateFrame. */
  private time = 0;
  private lastHitstopAt = -Infinity;
  private sinceGhost = Infinity;
  private readonly trail: Ghost[] = [];
  private readonly noise: PerlinNoise;

  constructor(
    private readonly settings: JuiceConfig,
    seed: number,
  ) {
    this.noise = new PerlinNoise(seed);
  }

  /** React to gameplay events; returns a function that disconnects. */
  connect(bus: EventBus<GameEvents>): () => void {
    return bus.on('grapple:hit', () => this.onGrappleHit());
  }

  /** Freeze (unless another hit froze the game within hitstopCooldown) and shake. */
  onGrappleHit(): void {
    if (this.time - this.lastHitstopAt >= this.settings.hitstopCooldown - EPSILON) {
      this.hitstop(this.settings.hitstopDuration);
      this.lastHitstopAt = this.time;
    }
    this.addTrauma(this.settings.hitTrauma);
  }

  // --- hitstop ------------------------------------------------------------

  /** Freeze for `seconds`; a shorter freeze never cuts a longer one short. */
  hitstop(seconds: number): void {
    this.freezeLeft = Math.max(this.freezeLeft, seconds);
  }

  get frozen(): boolean {
    return this.freezeLeft > EPSILON;
  }

  /** Call at the start of every fixed step: true means skip this step. */
  consumeFrozenStep(dt: number): boolean {
    if (!this.frozen) return false;
    this.freezeLeft -= dt;
    return true;
  }

  // --- screen shake --------------------------------------------------------

  get trauma(): number {
    return this.traumaLevel;
  }

  addTrauma(amount: number): void {
    this.traumaLevel = Math.min(1, this.traumaLevel + Math.max(amount, 0));
  }

  /** Advance by one display frame (real seconds), also during hitstop. */
  updateFrame(seconds: number): void {
    this.time += seconds;
    this.traumaLevel = Math.max(0, this.traumaLevel - this.settings.traumaDecay * seconds);
  }

  /** Offset in px to add to the drawn world this frame. */
  shakeOffset(out: Vec2 = { x: 0, y: 0 }): Vec2 {
    if (this.traumaLevel <= 0) {
      out.x = out.y = 0;
      return out;
    }
    const amplitude = this.traumaLevel * this.traumaLevel * this.settings.shakeMaxOffset;
    const t = this.time * this.settings.shakeFrequency;
    out.x = amplitude * this.noise.noise2(t, SHAKE_LANE_X);
    out.y = amplitude * this.noise.noise2(t, SHAKE_LANE_Y);
    return out;
  }

  // --- afterimage trail -----------------------------------------------------

  get ghosts(): readonly Ghost[] {
    return this.trail;
  }

  /** Call once per simulated step with the player's position, speed and facing. */
  recordTrail(x: number, y: number, speed: number, facing: -1 | 1, dt: number): void {
    const s = this.settings;
    for (const ghost of this.trail) ghost.age += dt;
    while (this.trail.length > 0 && this.trail[0]!.age >= s.trailLifetime - EPSILON) this.trail.shift();

    this.sinceGhost += dt;
    if (speed >= s.trailMinSpeed && this.sinceGhost >= s.trailInterval - EPSILON) {
      this.trail.push({ x, y, age: 0, facing });
      this.sinceGhost = 0;
    }
    const max = Math.max(0, Math.round(s.trailCount));
    while (this.trail.length > max) this.trail.shift();
  }

  clearTrail(): void {
    this.trail.length = 0;
    this.sinceGhost = Infinity;
  }
}
