/**
 * Fingers on the glass, turned into the same actions as keys and mouse buttons (InputManager), so
 * the climber feels no difference and any mix of them works.
 *
 * A finger belongs to what it landed on until it lifts: the stick, a button or the scene. So any
 * number of them work at once, and a thumb that slides off its button still holds it.
 * - stick: the arrow keys. It starts neutral wherever the thumb lands and comes along when the
 *   thumb slides far. Up and down need a longer and steeper push than left and right, since down
 *   drops off the branch and up costs strength.
 * - scene: the mouse; it points at a hold and keeps the vine until it lifts.
 * - vine: the same without pointing (AutoAim chooses).
 *
 * TouchLayer listens to the browser and draws; this knows neither.
 */
import type { TouchConfig } from '../config';
import type { Action, InputManager } from './InputManager';
import type { Vec2 } from './MathUtils';

export type TouchZone = 'stick' | 'jump' | 'dash' | 'vine' | 'scene';
type Direction = Extract<Action, 'left' | 'right' | 'up' | 'down'>;

const ACTIONS: Readonly<Record<Exclude<TouchZone, 'stick'>, Action>> = { jump: 'jump', dash: 'dash', vine: 'grapple', scene: 'grapple' };
const STICK_SOURCE = 'TouchStick';
const sourceOf = (id: number): string => `Touch${id}`;

/** Whether to show the touch controls: 'on', 'off', or 'auto' for devices whose main pointer is a finger. */
export function touchWanted(mode: string, coarsePointer: boolean): boolean {
  return mode === 'on' || (mode !== 'off' && coarsePointer);
}

/** The arrow keys that a stick pushed to (x, y) holds down, in shares of its radius. */
export function stickDirections(x: number, y: number, s: TouchConfig['stick']): Direction[] {
  const across = Math.abs(x);
  const along = Math.abs(y);
  const held: Direction[] = [];
  if (across >= s.deadZone && across >= along * s.horizontalSlope) held.push(x < 0 ? 'left' : 'right');
  if (along >= s.verticalDeadZone && along >= across * s.verticalSlope) held.push(y < 0 ? 'up' : 'down');
  return held;
}

interface Finger {
  zone: TouchZone;
  x: number;
  y: number;
}

export class TouchControls {
  /** Radius of the stick as it is drawn now, in px. */
  stickRadius = 1;

  private readonly fingers = new Map<number, Finger>();
  private steering: number | null = null;
  /** The finger that holds the vine: the last one that asked for it. */
  private hooking: number | null = null;
  private readonly base: Vec2 = { x: 0, y: 0 };
  private readonly knob: Vec2 = { x: 0, y: 0 };
  private pointed: Direction[] = [];

  constructor(
    private readonly input: Pick<InputManager, 'press' | 'release'>,
    private readonly settings: TouchConfig['stick'],
  ) {}

  /** For drawing: whether a thumb is on it, its middle on the screen and how far the knob is from there. */
  get stick(): { held: boolean; base: Readonly<Vec2>; knob: Readonly<Vec2> } {
    return { held: this.steering !== null, base: this.base, knob: this.knob };
  }

  /** Where a finger points at the scene (screen px) while it holds the vine; null: nobody points. */
  get aimPoint(): Vec2 | null {
    const finger = this.hooking === null ? undefined : this.fingers.get(this.hooking);
    return finger?.zone === 'scene' ? { x: finger.x, y: finger.y } : null;
  }

  isHeld(zone: TouchZone): boolean {
    for (const [id, finger] of this.fingers) {
      if (finger.zone === zone && (ACTIONS[zone as keyof typeof ACTIONS] !== 'grapple' || id === this.hooking)) return true;
    }
    return false;
  }

  down(id: number, zone: TouchZone, x: number, y: number): void {
    if (this.fingers.has(id)) this.up(id); // its lift got lost
    if (zone === 'stick' && this.steering !== null) return; // one thumb steers
    this.fingers.set(id, { zone, x, y });
    if (zone === 'stick') {
      this.steering = id;
      this.base.x = x;
      this.base.y = y;
      return;
    }
    const action = ACTIONS[zone];
    if (action === 'grapple') {
      // From vine to vine: the hold before is let go of, so that this press hooks anew.
      if (this.hooking !== null) this.input.release(action, sourceOf(this.hooking));
      this.hooking = id;
    }
    this.input.press(action, sourceOf(id));
  }

  move(id: number, x: number, y: number): void {
    const finger = this.fingers.get(id);
    if (!finger) return;
    finger.x = x;
    finger.y = y;
    if (finger.zone === 'stick') this.steer(x, y);
  }

  up(id: number): void {
    const finger = this.fingers.get(id);
    if (!finger) return;
    this.fingers.delete(id);
    if (finger.zone === 'stick') {
      this.steering = null;
      this.knob.x = this.knob.y = 0;
      this.point([]);
      return;
    }
    this.input.release(ACTIONS[finger.zone], sourceOf(id));
    if (this.hooking === id) this.hooking = null;
  }

  /** Forget every finger: the controls went away, or the window lost them. */
  releaseAll(): void {
    for (const id of [...this.fingers.keys()]) this.up(id);
  }

  private steer(x: number, y: number): void {
    const radius = Math.max(this.stickRadius, 1);
    let dx = x - this.base.x;
    let dy = y - this.base.y;
    const far = Math.hypot(dx, dy);
    if (far > radius) {
      const share = radius / far;
      this.base.x += dx * (1 - share);
      this.base.y += dy * (1 - share);
      dx *= share;
      dy *= share;
    }
    this.knob.x = dx;
    this.knob.y = dy;
    this.point(stickDirections(dx / radius, dy / radius, this.settings));
  }

  private point(next: Direction[]): void {
    for (const d of this.pointed) if (!next.includes(d)) this.input.release(d, STICK_SOURCE);
    for (const d of next) this.input.press(d, STICK_SOURCE); // held already: no second press
    this.pointed = next;
  }
}
