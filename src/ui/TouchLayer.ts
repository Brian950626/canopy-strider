/**
 * The touch controls over the game (DOM; numbers in touch.config.json, look in theme.ts): a stick
 * for the left thumb, jump, dash and vine for the right one, pause in the corner, and a tip until
 * the first swing. TouchLayout says where things are, TouchControls what each finger does.
 *
 * Nothing of it exists until touch mode is turned on, and turning it off takes its listeners away
 * again: a game with keyboard and mouse never meets it. While it is on, the mouse is a finger too,
 * so that it can be tried on a desktop.
 */
import type { TouchConfig } from '../config';
import type { EventBus } from '../core/EventBus';
import type { GameEvents } from '../core/GameEvents';
import type { InputManager } from '../core/InputManager';
import { TouchControls } from '../core/TouchControls';
import { iconElement, type IconId } from './icons';
import { onTap } from './tap';
import { fitZoom, touchLayout, type Circle, type Insets, type TouchLayout } from './TouchLayout';

type PadId = 'vine' | 'jump' | 'dash';

/** What each control does; the pause page explains them with the same words. */
export const TOUCH_GUIDE: readonly { icon: IconId; name: string; text: string }[] = [
  { icon: 'stick', name: '搖桿', text: '左右移動、擺盪，上下收放藤蔓' },
  { icon: 'vine', name: '藤蔓', text: '按住鉤住上方的枝條，放開就飛出去；也可以直接按住想鉤的枝條' },
  { icon: 'jump', name: '跳躍', text: '跳起，空中按住滑翔' },
  { icon: 'dash', name: '衝刺', text: '在空中朝搖桿的方向衝刺' },
];
const PADS: readonly PadId[] = ['vine', 'jump', 'dash'];
const nameOf = (id: IconId): string => TOUCH_GUIDE.find((g) => g.icon === id)?.name ?? '';

/** One at a time, until the first vine has been hooked and let go of. */
const TIPS = ['按住「藤蔓」，鉤住上方的枝條', '推搖桿擺盪、往上推收短藤蔓，放開「藤蔓」就飛出去'];

export interface TouchLayerHooks {
  onPause(): void;
  /** Touch mode was turned on or off, or the screen changed: put the HUD in its new places. */
  onLayout(): void;
}

interface View {
  root: HTMLElement;
  stick: HTMLElement;
  knob: HTMLElement;
  pads: Record<PadId, HTMLElement>;
  pause: HTMLButtonElement;
  tip: HTMLElement;
  /** As large as what is lost to notch, corners and system bars: left and top, right and bottom. */
  safe: [HTMLElement, HTMLElement];
}

export class TouchLayer {
  readonly controls: TouchControls;
  /** Where everything is; null while touch mode is off. */
  layout: TouchLayout | null = null;
  insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  /** How far the camera steps back on a small screen; 1 while touch mode is off. */
  fit = 1;

  private view: View | null = null;
  private listeners: AbortController | null = null;
  private playing = false;
  private width = 0;
  private lesson = 0;

  constructor(
    private readonly surface: HTMLElement,
    private readonly input: InputManager,
    private readonly config: TouchConfig,
    /** Width of the status panel at full size. */
    private readonly panelWidth: () => number,
    private readonly hooks: TouchLayerHooks,
  ) {
    this.controls = new TouchControls(input, config.stick);
  }

  get on(): boolean {
    return this.layout !== null;
  }

  connect(bus: EventBus<GameEvents>): () => void {
    const offs = [
      bus.on('grapple:hit', () => (this.lesson = Math.max(this.lesson, 1))),
      bus.on('player:state', (e) => {
        if (e.from === 'swinging' && this.lesson === 1) this.lesson = 2;
      }),
    ];
    return () => offs.forEach((off) => off());
  }

  set(on: boolean): void {
    if (on === this.on) return;
    this.input.touch = on;
    document.body.classList.toggle('cs-touch', on);
    this.controls.releaseAll();
    this.listeners?.abort();
    this.listeners = null;
    if (on) {
      this.view ??= this.build();
      this.playing = false; // the next render shows it
      this.listen(this.view);
      this.measure();
      return;
    }
    if (this.view) this.view.root.style.display = 'none';
    this.layout = null;
    this.fit = 1;
    this.hooks.onLayout();
  }

  /** Read the screen and the settings again. */
  measure(): void {
    const { view, config } = this;
    if (!view || !this.input.touch) return;
    const width = window.innerWidth;
    const height = window.innerHeight;
    const [start, end] = view.safe.map((e) => e.getBoundingClientRect()) as [DOMRect, DOMRect];
    this.insets = { top: start.height, right: end.width, bottom: end.height, left: start.width };
    if (width !== this.width) this.controls.releaseAll(); // turned round: the fingers are elsewhere now
    this.width = width;
    const layout = (this.layout = touchLayout(width, height, this.insets, config, this.panelWidth()));
    this.fit = fitZoom(width, height, config.view);
    this.controls.stickRadius = layout.stick.r;

    const { look } = config;
    const vars = { alpha: look.alpha, held: look.heldAlpha, stick: look.stickAlpha, icon: look.iconScale, label: `${look.labelSize * layout.scale}px`, knob: `${config.stick.knob * layout.scale * 2}px`, guard: `${look.guardTime}s` };
    for (const [name, value] of Object.entries(vars)) document.body.style.setProperty(`--cs-touch-${name}`, String(value));
    for (const id of PADS) place(view.pads[id], layout[id]);
    place(view.pause, layout.pause);
    place(view.stick, { x: layout.stick.r, y: layout.stick.r, r: layout.stick.r }); // render() moves it
    const { left, right, bottom } = layout.tip;
    Object.assign(view.tip.style, { left: `${left}px`, right: `${right}px`, bottom: `${bottom}px` });
    this.hooks.onLayout();
  }

  /** Once a frame. `playing`: the climb goes on and no page covers it. */
  render(playing: boolean): void {
    const { view, layout, controls } = this;
    if (!view || !layout) return;
    if (playing !== this.playing || (playing && view.root.style.display === 'none')) {
      this.playing = playing;
      controls.releaseAll();
      view.root.style.display = playing ? '' : 'none';
    }
    if (!playing) return;
    const { held, base, knob } = controls.stick;
    const at = held ? base : layout.stick;
    style(view.stick, 'transform', `translate(${(at.x - layout.stick.r).toFixed(1)}px, ${(at.y - layout.stick.r).toFixed(1)}px)`);
    style(view.knob, 'transform', `translate(${knob.x.toFixed(1)}px, ${knob.y.toFixed(1)}px)`);
    view.stick.classList.toggle('cs-held', held);
    for (const id of PADS) view.pads[id].classList.toggle('cs-held', controls.isHeld(id));
    const tip = TIPS[this.lesson] ?? '';
    if (view.tip.textContent !== tip) view.tip.textContent = tip;
    style(view.tip, 'display', tip ? '' : 'none');
  }

  private listen(view: View): void {
    const { surface, controls } = this;
    this.listeners = new AbortController();
    const { signal } = this.listeners;

    // The finger's first touch belongs to the game: no scrolling, zooming, long-press menu or
    // magnifier, and no mouse events made up from it, which would hook a second time.
    const keep = (e: Event) => {
      if (e.cancelable) e.preventDefault();
    };
    for (const target of [surface, view.root]) {
      target.addEventListener('touchstart', keep, { passive: false, signal });
      target.addEventListener('contextmenu', keep, { signal });
    }
    document.addEventListener('gesturestart', keep, { signal }); // Safari's own pinch event

    const land = (e: PointerEvent, zone: PadId | null) => {
      if (!this.playing || !this.layout || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const { left, top, right, bottom } = this.layout.zone;
      const onStick = e.clientX >= left && e.clientX <= right && e.clientY >= top && e.clientY <= bottom;
      controls.down(e.pointerId, zone ?? (onStick ? 'stick' : 'scene'), e.clientX, e.clientY);
      // Kept from its usual effect, the touch would leave the focus (and a phone's keyboard) in a DevPanel field.
      const field = document.activeElement;
      if (field instanceof HTMLElement && field !== document.body) field.blur();
    };
    surface.addEventListener('pointerdown', (e) => land(e, null), { signal });
    for (const id of PADS) view.pads[id].addEventListener('pointerdown', (e) => land(e, id), { signal });

    const lift = (e: PointerEvent) => controls.up(e.pointerId);
    window.addEventListener('pointermove', (e) => controls.move(e.pointerId, e.clientX, e.clientY), { signal });
    window.addEventListener('pointerup', lift, { signal });
    window.addEventListener('pointercancel', lift, { signal });
    window.addEventListener('blur', () => controls.releaseAll(), { signal });

    const measure = () => this.measure();
    window.addEventListener('resize', measure, { signal });
    window.addEventListener('orientationchange', () => controls.releaseAll(), { signal });
    // The safe area may change without the window: the phone turned half round has its notch on the other side.
    const observer = new ResizeObserver(measure);
    for (const e of view.safe) observer.observe(e);
    signal.addEventListener('abort', () => observer.disconnect());
  }

  private build(): View {
    const root = element('div', 'cs-pads');
    const stick = element('div', 'cs-stick');
    const knob = element('i', 'cs-knob');
    stick.append(iconElement('arrows'), knob);
    const pad = (id: PadId) => {
      const e = element('div', `cs-pad cs-pad-${id}`);
      const label = element('span', '');
      label.textContent = nameOf(id);
      e.append(iconElement(id), label);
      return e;
    };
    const pads = { vine: pad('vine'), jump: pad('jump'), dash: pad('dash') };
    // Held down and slid on, they say nothing to a screen reader; the keys do the same.
    for (const e of [stick, ...Object.values(pads)]) e.setAttribute('aria-hidden', 'true');
    const pause = document.createElement('button');
    pause.type = 'button';
    pause.className = 'cs-badge cs-pause';
    pause.setAttribute('aria-label', '暫停');
    pause.append(iconElement('pause'));
    onTap(pause, () => this.hooks.onPause());
    const tip = element('div', 'cs-tip');
    tip.setAttribute('role', 'status');
    const safe: View['safe'] = [element('i', 'cs-safe'), element('i', 'cs-safe cs-safe-end')];
    root.append(stick, ...PADS.map((id) => pads[id]), pause, tip);
    root.style.display = 'none';
    document.body.append(...safe, root);
    return { root, stick, knob, pads, pause, tip, safe };
  }
}

function element(tag: string, className: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = className;
  return e;
}

function place(e: HTMLElement, c: Circle): void {
  Object.assign(e.style, { left: `${c.x - c.r}px`, top: `${c.y - c.r}px`, width: `${c.r * 2}px`, height: `${c.r * 2}px` });
  e.style.setProperty('--d', `${c.r * 2}px`);
}

/** Writes to the page cost layout: only when something changed. */
function style(e: HTMLElement, name: string, value: string): void {
  if (e.style.getPropertyValue(name) !== value) e.style.setProperty(name, value);
}
