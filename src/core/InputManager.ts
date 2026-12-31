/**
 * Keyboard + mouse input, sampled once per fixed physics step.
 *
 * DOM listeners only queue raw transitions; `beginStep(dt)` (called at the start of
 * every fixed step) applies them in order. That keeps input deterministic: a display
 * frame that runs three physics steps delivers each press to exactly one step, and a
 * frame that runs none keeps its events for the next step.
 *
 * Presses also enter a short buffer (`bufferTime`), so a jump pressed just before
 * landing, or a grapple pressed just before an anchor comes in range, still counts.
 * Touch controls press the same actions (TouchControls). Gamepad support is planned for a later
 * milestone.
 */
import type { InputConfig } from '../config';

export type Action = 'left' | 'right' | 'up' | 'down' | 'jump' | 'grapple' | 'dash';

/** What gameplay code may read. The player never sees raw DOM events. */
export interface InputReader {
  isDown(action: Action): boolean;
  wasPressed(action: Action): boolean;
  wasReleased(action: Action): boolean;
  hasBuffered(action: Action): boolean;
  consumeBuffered(action: Action): boolean;
  /** -1 left, 1 right, 0 for none or both. */
  axisX(): -1 | 0 | 1;
  /** -1 up, 1 down, 0 for none or both (screen direction). */
  axisY(): -1 | 0 | 1;
  /** True once the pointer has moved or clicked, so the cursor means something. */
  pointerActive(): boolean;
}

export interface PointerPosition {
  x: number;
  y: number;
}

const KEY_BINDINGS: Readonly<Record<string, Action>> = {
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  Space: 'jump',
  ShiftLeft: 'dash',
  ShiftRight: 'dash',
};
const MOUSE_BINDINGS: Readonly<Record<number, Action>> = { 0: 'grapple', 2: 'dash' };

/** Absorbs float error when ageing buffered presses by fixed steps. */
const AGE_EPSILON = 1e-9;

interface RawEvent {
  action: Action;
  down: boolean;
}

export class InputManager implements InputReader {
  private readonly queue: RawEvent[] = [];
  /** Sources (key codes, mouse buttons) currently holding each action down. */
  private readonly sources = new Map<Action, Set<string>>();
  private readonly down = new Set<Action>();
  private readonly pressed = new Set<Action>();
  private readonly released = new Set<Action>();
  /** Age in seconds of the latest unconsumed press per action. */
  private readonly buffer = new Map<Action, number>();
  private readonly pointerPos: PointerPosition = { x: 0, y: 0 };
  private pointerSeen = false;
  /**
   * Touch controls are on: they aim and hook, and the pointer, which every finger moves, does
   * neither. The keys go on working.
   */
  touch = false;

  constructor(private readonly settings: InputConfig) {}

  get pointer(): Readonly<PointerPosition> {
    return this.pointerPos;
  }

  /** Queue a press from `source`; only the first held source of an action counts. */
  press(action: Action, source: string = action): void {
    let held = this.sources.get(action);
    if (!held) this.sources.set(action, (held = new Set()));
    if (held.has(source)) return;
    held.add(source);
    if (held.size === 1) this.queue.push({ action, down: true });
  }

  /** Queue a release from `source`; the action is released when its last source lets go. */
  release(action: Action, source: string = action): void {
    const held = this.sources.get(action);
    if (!held?.delete(source)) return;
    if (held.size === 0) this.queue.push({ action, down: false });
  }

  /** Release everything (window lost focus, so key-ups will never arrive). */
  releaseAll(): void {
    for (const [action, held] of this.sources) {
      if (held.size > 0) this.queue.push({ action, down: false });
      held.clear();
    }
  }

  /** Release everything, and forget the presses nothing has answered yet: a page came up over the game. */
  clear(): void {
    this.sources.clear();
    this.buffer.clear();
    this.queue.length = 0;
    for (const action of this.down) this.queue.push({ action, down: false });
  }

  setPointer(x: number, y: number): void {
    this.pointerPos.x = x;
    this.pointerPos.y = y;
    this.pointerSeen = true;
  }

  pointerActive(): boolean {
    return this.pointerSeen && !this.touch;
  }

  /** Apply queued events for the fixed step about to run. */
  beginStep(dt: number): void {
    const maxAge = Math.max(this.settings.bufferTime, 0) + AGE_EPSILON;
    for (const [action, age] of this.buffer) {
      const older = age + dt;
      if (older > maxAge) this.buffer.delete(action);
      else this.buffer.set(action, older);
    }

    this.pressed.clear();
    this.released.clear();
    for (const { action, down } of this.queue) {
      if (down) {
        this.down.add(action);
        this.pressed.add(action);
        this.buffer.set(action, 0);
      } else {
        this.down.delete(action);
        this.released.add(action);
      }
    }
    this.queue.length = 0;
  }

  isDown(action: Action): boolean {
    return this.down.has(action);
  }

  wasPressed(action: Action): boolean {
    return this.pressed.has(action);
  }

  wasReleased(action: Action): boolean {
    return this.released.has(action);
  }

  hasBuffered(action: Action): boolean {
    return this.buffer.has(action);
  }

  consumeBuffered(action: Action): boolean {
    return this.buffer.delete(action);
  }

  axisX(): -1 | 0 | 1 {
    return axis(this.down.has('left'), this.down.has('right'));
  }

  axisY(): -1 | 0 | 1 {
    return axis(this.down.has('up'), this.down.has('down'));
  }

  /**
   * Listen to the browser. Keys and pointer movement come from `win`; grapple presses
   * only from `surface` (the game canvas), so clicks on the DevPanel never fire the vine.
   * Returns a function that removes every listener.
   */
  attach(win: Window, surface: HTMLElement): () => void {
    const isTyping = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const action = KEY_BINDINGS[e.code];
      if (!action || isTyping(e.target)) return;
      e.preventDefault(); // Space and arrows would scroll the page.
      this.press(action, e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const action = KEY_BINDINGS[e.code];
      if (action) this.release(action, e.code);
    };
    const toSurface = (e: MouseEvent) => {
      if (this.touch) return;
      const rect = surface.getBoundingClientRect();
      this.setPointer(e.clientX - rect.left, e.clientY - rect.top);
    };
    // No preventDefault here: it would also cancel the browser moving focus off a DevPanel
    // field, which then keeps swallowing every game key.
    // Buttons use mousedown/mouseup, which fire for every button. Pointer events do not: a
    // second button pressed while another is held (e.g. grapple during a right-click dash) only
    // produces a pointermove, so it would be missed.
    const onMouseDown = (e: MouseEvent) => {
      toSurface(e);
      const action = MOUSE_BINDINGS[e.button];
      if (action === 'grapple' && this.touch) return; // TouchLayer takes it as a finger
      if (action) this.press(action, `Mouse${e.button}`);
    };
    const onMouseUp = (e: MouseEvent) => {
      const action = MOUSE_BINDINGS[e.button];
      if (action) this.release(action, `Mouse${e.button}`);
    };
    // A cancelled pointer (touch or pen taken over by the system) releases every mouse action.
    const onPointerCancel = () => {
      for (const [button, action] of Object.entries(MOUSE_BINDINGS)) this.release(action, `Mouse${button}`);
    };
    const onBlur = () => this.releaseAll();
    const onContextMenu = (e: Event) => e.preventDefault();

    win.addEventListener('keydown', onKeyDown);
    win.addEventListener('keyup', onKeyUp);
    win.addEventListener('pointermove', toSurface);
    win.addEventListener('mouseup', onMouseUp);
    win.addEventListener('pointercancel', onPointerCancel);
    win.addEventListener('blur', onBlur);
    surface.addEventListener('mousedown', onMouseDown);
    surface.addEventListener('contextmenu', onContextMenu);

    return () => {
      win.removeEventListener('keydown', onKeyDown);
      win.removeEventListener('keyup', onKeyUp);
      win.removeEventListener('pointermove', toSurface);
      win.removeEventListener('mouseup', onMouseUp);
      win.removeEventListener('pointercancel', onPointerCancel);
      win.removeEventListener('blur', onBlur);
      surface.removeEventListener('mousedown', onMouseDown);
      surface.removeEventListener('contextmenu', onContextMenu);
    };
  }
}

function axis(negative: boolean, positive: boolean): -1 | 0 | 1 {
  return negative === positive ? 0 : negative ? -1 : 1;
}
