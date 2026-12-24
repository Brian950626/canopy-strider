/**
 * Aoi's animation: which clip and frame show, how the figure leans, and how her cape moves.
 * Pure logic, no Pixi, so it is tested in Node; PlayerPictures draws it. It only reads what the
 * climber does and never changes it. Every number is in assets.config.json `character`.
 *
 * - Clips are a small state machine on top of the player's own: idle and run on a surface (with
 *   two speeds, so that it does not flicker between them), swing on the vine, glide on the wing.
 *   Leaps, falls and dashes hold the run's first frame, a leap: there is no other airborne pose.
 * - A few painted frames do not make a motion by themselves, so the figure also hops and rocks
 *   as it runs, hangs along the vine, and pitches with the flight path.
 * - The cape is one damped spring in the figure's space: it stays behind when the climber speeds
 *   up, swings on when they stop, and is blown up by a fall. The flutter comes on top.
 *
 * Advance it with simulation time, so that hitstop freezes it too.
 */
import type { CharacterClip, CharacterConfig, PlayerConfig } from '../config';
import { clamp, lerp, type Vec2 } from '../core/MathUtils';
import type { PlayerStateId } from '../entities/player/PlayerStateMachine';

/** What the animation needs to know about the climber. */
export interface Motion {
  state: PlayerStateId;
  /** Feet on a surface, also while holding a vine. */
  supported: boolean;
  /** px/s. */
  vel: Readonly<Vec2>;
  facing: -1 | 1;
  /** Unit vector to the hooked anchor; null when there is none. */
  toAnchor: Readonly<Vec2> | null;
}

export class PlayerAnimator {
  /** Px above the ground. */
  hop = 0;
  /** Radians in the figure's space (it looks right): forward is positive. */
  tilt = 0;
  /** How far the tip of the cape is from where it is painted, in frame sizes. */
  readonly sway: Vec2 = { x: 0, y: 0 };
  /** Strength (0..1) and phase (radians) of the cape's flutter. */
  flutter = 0;
  wave = 0;

  private current: CharacterClip = 'idle';
  /** Frames since the clip began. */
  private phase = 0;
  /** Hops since the run began. */
  private strides = 0;
  private facing: -1 | 1 = 1;
  private readonly lastVel: Vec2 = { x: 0, y: 0 };
  private readonly swaySpeed: Vec2 = { x: 0, y: 0 };

  constructor(
    private readonly character: CharacterConfig,
    private readonly player: Pick<PlayerConfig, 'runSpeed'>,
  ) {}

  get clip(): CharacterClip {
    return this.current;
  }

  /** Which of `count` frames shows, counted from 0. */
  frame(count: number): number {
    if (count <= 1) return 0;
    const step = Math.floor(this.phase);
    if (this.character.clips[this.current].loop !== 'pingpong') return step % count;
    const k = step % (2 * count - 2);
    return k < count ? k : 2 * count - 2 - k;
  }

  update(dt: number, motion: Motion): void {
    const next = this.clipFor(motion);
    if (next !== this.current) {
      this.current = next;
      this.phase = 0;
      this.strides = 0;
    }
    this.advance(dt, motion);
    this.lean(dt, motion);
    this.blow(dt, motion);
    this.facing = motion.facing;
  }

  private clipFor({ state, supported, vel }: Motion): CharacterClip {
    if (supported) {
      const { runFrom, runTo } = this.character.look;
      return Math.abs(vel.x) > (this.current === 'run' ? runTo : runFrom) ? 'run' : 'idle';
    }
    if (state === 'swinging') return 'swing';
    if (state === 'gliding') return 'glide';
    return 'run';
  }

  private advance(dt: number, { supported, vel }: Motion): void {
    const { clips, look } = this.character;
    let pace = 1;
    if (this.current === 'run') pace = supported ? Math.abs(vel.x) / Math.max(this.player.runSpeed, 1) : 0;
    this.phase += clips[this.current].fps * pace * dt;
    const running = this.current === 'run' && supported;
    if (running) this.strides += look.hopRate * pace * dt;
    else if (this.current === 'run') this.phase = 0; // the leap is the first frame
    this.hop = running ? look.hop * Math.abs(Math.sin(Math.PI * this.strides)) : 0;
  }

  private lean(dt: number, motion: Motion): void {
    const target = this.tiltFor(motion);
    // Turning around mirrors the figure, so the old lean means nothing any more.
    if (motion.facing !== this.facing) this.tilt = target;
    else this.tilt = lerp(target, this.tilt, Math.exp(-Math.max(this.character.look.tiltSharpness, 0) * dt));
  }

  private tiltFor({ supported, vel, facing, toAnchor }: Motion): number {
    const { look, cloth } = this.character;
    const ahead = Math.abs(vel.x);
    if (this.current === 'swing') {
      if (!toAnchor) return 0;
      const vine = Math.atan2(toAnchor.x * facing, -toAnchor.y);
      return clamp((vine - look.ropeAngle) * look.swingFollow, -look.swingMaxTilt, look.swingMaxTilt);
    }
    if (this.current === 'glide') return clamp(Math.atan2(vel.y, ahead), -look.glidePitch, look.glidePitch);
    if (this.current === 'idle') return 0;
    if (supported) return look.rock * Math.sin(Math.PI * this.strides);
    return look.airTilt * clamp(vel.y / Math.max(cloth.fullSpeed, 1), -1, 1);
  }

  private blow(dt: number, { vel, facing }: Motion): void {
    const c = this.character.cloth;
    const full = Math.max(c.fullSpeed, 1);
    this.flutter = lerp(c.calm, 1, clamp(Math.hypot(vel.x, vel.y) / full, 0, 1));
    this.wave += c.flutterSpeed * this.flutter * dt;

    // Into the figure's space: mirrored, then turned back by its lean.
    const cos = Math.cos(this.tilt);
    const sin = Math.sin(this.tilt);
    const kick = { x: (vel.x - this.lastVel.x) * facing, y: vel.y - this.lastVel.y };
    const rise = -clamp(vel.y / full, -1, 1) * c.lift * c.maxSway;
    this.spring('x', dt, sin * rise, -(cos * kick.x + sin * kick.y) * c.lag);
    this.spring('y', dt, cos * rise, -(cos * kick.y - sin * kick.x) * c.lag);
    this.lastVel.x = vel.x;
    this.lastVel.y = vel.y;
  }

  /** One backward Euler step toward `rest`, stable for any stiffness; a bound stops it there. */
  private spring(axis: 'x' | 'y', dt: number, rest: number, kick: number): void {
    const { stiffness, damping, maxSway } = this.character.cloth;
    const k = Math.max(stiffness, 0);
    const c = Math.max(damping, 0);
    const from = this.sway[axis];
    const speed = (this.swaySpeed[axis] + kick - k * dt * (from - rest)) / (1 + c * dt + k * dt * dt);
    const next = from + speed * dt;
    this.sway[axis] = clamp(next, -maxSway, maxSway);
    this.swaySpeed[axis] = this.sway[axis] === next ? speed : 0;
  }
}
