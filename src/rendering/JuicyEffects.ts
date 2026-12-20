/**
 * Game feel: hitstop, screen shake and afterimage trails. Pure logic, no Pixi, so it is
 * tested in Node; main.ts applies it to the loop and PlayerRenderer draws the ghosts.
 *
 * - Hitstop is counted in fixed steps: while frozen, main.ts skips the whole step (input
 *   stays queued for the next real step) and holds every rendered pose still.
 * - Screen shake uses the "trauma" model: hits add trauma (capped at 1), it decays per
 *   real second, and the offset is trauma^2 * shakeMaxOffset * smooth Perlin noise. It is
 *   applied to the drawn world only, never to the simulation camera or the aim.
 * - Afterimages are sampled in simulation time while the player is fast and fade out;
 *   during a dash they are dropped every dashTrailInterval for a dense trail.
 * - Squash and stretch: one scalar s along an axis angle, a damped spring advanced in
 *   simulation steps (so it freezes with hitstop). along = 1 + s, across = 1 / (1 + s), so the
 *   figure keeps its area. Dashes stretch along the dash; landings and dash impacts squash.
 */
import type { FeelConfig, JuiceConfig } from '../config';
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
/** Bounds on s, so the figure stays recognisable at any DevPanel value. */
const MIN_SQUASH = -0.5;
const MAX_SQUASH = 0.8;
/** Squash axis for landings: vertical. */
const VERTICAL = Math.PI / 2;

export interface Squash {
  /** Scale along the axis. */
  along: number;
  /** Scale across the axis (1 / along: area is kept). */
  across: number;
  /** Axis angle in radians (world space, y down). */
  angle: number;
  /** Fixed point of the deformation: the feet for landings, the body centre for dashes. */
  pivot: 'feet' | 'centre';
}

export class JuicyEffects {
  private freezeLeft = 0;
  private traumaLevel = 0;
  /** Real seconds, advanced by updateFrame. */
  private time = 0;
  private lastHitstopAt = -Infinity;
  private sinceGhost = Infinity;
  private readonly trail: Ghost[] = [];
  private readonly noise: PerlinNoise;
  private squashAmount = 0;
  private squashSpeed = 0;
  private readonly squashView: Squash = { along: 1, across: 1, angle: 0, pivot: 'feet' };

  constructor(
    private readonly settings: JuiceConfig,
    private readonly feel: FeelConfig,
    seed: number,
  ) {
    this.noise = new PerlinNoise(seed);
  }

  /** React to gameplay events; returns a function that disconnects them all. */
  connect(bus: EventBus<GameEvents>): () => void {
    const offs = [
      bus.on('grapple:hit', () => this.onGrappleHit()),
      bus.on('dash:start', (e) => this.onDashStart(e.dirX, e.dirY)),
      bus.on('dash:impact', () => this.onDashImpact()),
      bus.on('player:land', (e) => this.onLand(e.speed)),
    ];
    return () => offs.forEach((off) => off());
  }

  /** Freeze (unless another hit froze the game within hitstopCooldown) and shake. */
  onGrappleHit(): void {
    this.cooledHitstop(this.settings.hitstopDuration);
    this.addTrauma(this.settings.hitTrauma);
  }

  /** Dash wind-up: a light shake and a stretch along the dash. */
  onDashStart(dirX: number, dirY: number): void {
    this.addTrauma(this.feel.dashTrauma);
    this.squashImpulse(this.feel.dashStretch, Math.atan2(dirY, dirX), 'centre');
  }

  /** A dash slammed into a surface: a short freeze, a harder shake and a squash. */
  onDashImpact(): void {
    this.cooledHitstop(this.feel.dashImpactHitstop);
    this.addTrauma(this.feel.dashImpactTrauma);
    this.squashImpulse(-this.feel.maxLandSquash, VERTICAL);
  }

  /** Landing squash, growing with the downward speed above minLandSquashSpeed. */
  onLand(speed: number): void {
    const f = this.feel;
    const excess = speed - f.minLandSquashSpeed;
    if (excess <= 0) return;
    this.squashImpulse(-Math.min(f.maxLandSquash, f.landSquashPerSpeed * excess), VERTICAL);
  }

  private cooledHitstop(seconds: number): void {
    if (this.time - this.lastHitstopAt < this.settings.hitstopCooldown - EPSILON) return;
    this.hitstop(seconds);
    if (seconds > 0) this.lastHitstopAt = this.time;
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
  recordTrail(x: number, y: number, speed: number, facing: -1 | 1, dt: number, dashing = false): void {
    const s = this.settings;
    for (const ghost of this.trail) ghost.age += dt;
    while (this.trail.length > 0 && this.trail[0]!.age >= s.trailLifetime - EPSILON) this.trail.shift();

    this.sinceGhost += dt;
    const interval = dashing ? this.feel.dashTrailInterval : s.trailInterval;
    const last = this.trail[this.trail.length - 1];
    const samePlace = !!last && last.x === x && last.y === y; // e.g. the dash wind-up step
    if (!samePlace && speed >= s.trailMinSpeed && this.sinceGhost >= interval - EPSILON) {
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

  /** Back to rest (respawn, regenerated world): no freeze, shake, squash or ghosts. */
  reset(): void {
    this.freezeLeft = 0;
    this.lastHitstopAt = -Infinity;
    this.traumaLevel = 0;
    this.squashAmount = 0;
    this.squashSpeed = 0;
    this.clearTrail();
  }

  // --- squash and stretch ---------------------------------------------------

  /** Current scale; along * across is always 1. The returned object is reused. */
  get squash(): Readonly<Squash> {
    const along = 1 + this.squashAmount;
    this.squashView.along = along;
    this.squashView.across = 1 / along;
    return this.squashView;
  }

  /** Kick the shape to s = amount along `angle`; a weaker kick never cuts a stronger one short. */
  squashImpulse(amount: number, angle: number, pivot: Squash['pivot'] = 'feet'): void {
    const clamped = Math.min(Math.max(amount, MIN_SQUASH), MAX_SQUASH);
    if (clamped === 0) return;
    // A weaker kick the same way is ignored; an opposite kick (an impact squash arriving while
    // the dash stretch is still in flight) always wins.
    const sameWay = Math.sign(clamped) === Math.sign(this.squashAmount);
    if (sameWay && Math.abs(clamped) < Math.abs(this.squashAmount)) return;
    this.squashAmount = clamped;
    this.squashSpeed = 0;
    this.squashView.angle = angle;
    this.squashView.pivot = pivot;
  }

  /**
   * Advance the spring one simulated step with backward (fully implicit) Euler, which is
   * stable for any stiffness and damping the DevPanel allows; hitting a bound stops it there.
   */
  stepSquash(dt: number): void {
    const k = Math.max(this.feel.squashStiffness, 0);
    const c = Math.max(this.feel.squashDamping, 0);
    this.squashSpeed = (this.squashSpeed - k * dt * this.squashAmount) / (1 + c * dt + k * dt * dt);
    const next = this.squashAmount + this.squashSpeed * dt;
    this.squashAmount = Math.min(Math.max(next, MIN_SQUASH), MAX_SQUASH);
    if (this.squashAmount !== next) this.squashSpeed = 0;
  }
}
