/**
 * The climber's state on screen (DOM, render.config.json `ui`): health, stamina and wind energy
 * as bars with their numbers, seeds and clock, altitude and what rises below; under it the
 * buffs that work and what holds on; key hints along the bottom (H hides them); the edge of the
 * screen glows red after a hit and while health is low.
 *
 * hudView is the pure part: what to show, and in which colour. HudPanel only writes what changed.
 */
import type { BuffId, BuffsConfig, UiConfig } from '../config';
import type { EventBus } from '../core/EventBus';
import type { GameEvents } from '../core/GameEvents';
import { clamp } from '../core/MathUtils';
import { formatTime, seedCounter } from '../rendering/ProgressHud';
import { iconElement, type IconId } from './icons';
import { typeset } from './Numerals';
import { keycap } from './theme';
import type { HudPlaces, TouchLayout } from './TouchLayout';

export interface HudState {
  hp: { value: number; max: number };
  stamina: { value: number; max: number; exhausted: boolean };
  energy: { value: number; max: number; cooldown: number };
  dashCost: number;
  seeds: number;
  /** null in endless mode. */
  seedTotal: number | null;
  time: number;
  /** Left and right half of the altitude line. */
  altitude: readonly [string, string];
  /** What rises below, or ''. */
  below: string;
  belowWarn: boolean;
  buffs: readonly { id: BuffId; seconds: number; share: number }[];
  leeches: number;
  resting: boolean;
  /** In an air stream or updraft that carries the climber. */
  carried: boolean;
  /** Stamina costs nothing now. */
  free: boolean;
  /** A potion is in reach but not needed: health is full. */
  spare: boolean;
}

export interface Meter {
  share: number;
  text: string;
  /** What the value is measured against. */
  max: string;
  color: string;
  low: boolean;
}

export interface Chip {
  key: string;
  icon: IconId;
  color: string;
  title: string;
  detail: string;
  /** Share of its time left; 1 for what has no end. */
  share: number;
  bad: boolean;
}

export interface HudView {
  hp: Meter;
  stamina: Meter;
  wind: Meter;
  chips: Chip[];
}

function meter(value: number, max: number, color: (share: number) => string, lowAt: number): Meter {
  const share = max > 0 ? clamp(value / max, 0, 1) : 0;
  // Rounded up: a climber who still stands never reads 0.
  return { share, text: String(Math.ceil(clamp(value, 0, max) - 1e-6)), max: String(Math.ceil(max)), color: color(share), low: share <= lowAt };
}

export function hudView(s: HudState, u: UiConfig, buffs: BuffsConfig['kinds']): HudView {
  const chips: Chip[] = s.buffs.map((b) => {
    const { name, hint, color } = buffs[b.id];
    return { key: b.id, icon: b.id, color, title: `${name}  ${Math.ceil(b.seconds)}s`, detail: hint, share: b.share, bad: false };
  });
  if (s.stamina.exhausted) chips.push({ key: 'spent', icon: 'stamina', color: u.staminaEmpty, title: '力氣耗盡', detail: '落腳歇一下才能再抓', share: 1, bad: true });
  if (s.leeches > 0) chips.push({ key: 'leech', icon: 'leech', color: u.hpLow, title: `苔蛭 ×${s.leeches}`, detail: '左右甩動或衝刺甩開', share: 1, bad: true });
  if (s.resting) chips.push({ key: 'rest', icon: 'rest', color: u.staminaHigh, title: '樹洞歇息', detail: '力氣快速回復', share: 1, bad: false });
  else if (s.carried) chips.push({ key: 'stream', icon: 'wind', color: u.wind, title: '順著氣流', detail: '省力、上升、衝刺更快好', share: 1, bad: false });
  if (s.spare) chips.push({ key: 'potion', icon: 'potion', color: u.hpHigh, title: '回血藥水', detail: '生命已滿，先留著', share: 1, bad: false });
  return {
    hp: meter(s.hp.value, s.hp.max, (share) => (share <= u.lowAt ? u.hpLow : share <= u.midAt ? u.hpMid : u.hpHigh), u.lowAt),
    stamina: meter(
      s.stamina.value,
      s.stamina.max,
      (share) => (s.stamina.exhausted ? u.staminaEmpty : s.free ? u.staminaFree : share <= u.lowAt ? u.staminaLow : u.staminaHigh),
      u.lowAt,
    ),
    wind: meter(s.energy.value, s.energy.max, () => u.wind, -1),
    chips,
  };
}

/** What a screen reader should say when it changes; empty while all is well. */
export function hudAlert(s: HudState, u: UiConfig): string {
  const alerts = [
    s.hp.max > 0 && s.hp.value / s.hp.max <= u.lowAt && '生命偏低',
    s.stamina.exhausted && '力氣耗盡',
    s.leeches > 0 && '被苔蛭附著',
    s.belowWarn && '下方的危險正在逼近',
  ];
  return alerts.filter(Boolean).join('，');
}

const HINTS: readonly (readonly [keys: readonly string[], text: string])[] = [
  [['A', 'D'], '移動'],
  [['空白鍵'], '跳躍，空中按住滑翔'],
  [['左鍵'], '藤蔓'],
  [['W', 'S'], '收放藤蔓'],
  [['Shift'], '衝刺'],
  [['H'], '隱藏提示'],
];
const HINTS_KEY = 'canopy-strider.hints';

interface MeterView {
  root: HTMLElement;
  ghost: HTMLElement;
  fill: HTMLElement;
  ticks: HTMLElement;
  value: HTMLElement;
  /** '+35' over the bar, after a potion. */
  gain: HTMLElement;
  shown: number;
  trail: number;
  /** Seconds left of the warning and of the good news. */
  flash: number;
  gained: number;
}

export class HudPanel {
  /** On a touch screen: where the panel and the chips go; null: their places in the config. */
  place: TouchLayout['panel'] | null = null;
  chipPlace: HudPlaces['chips'] | null = null;

  private readonly root = element('div', 'cs-hud');
  private readonly chipBox = element('div', 'cs-chips');
  private readonly hints = element('div', 'cs-hints');
  private readonly edge = element('div', 'cs-hurt');
  private readonly alert = element('div', 'cs-sr');
  private readonly meters: Record<'hp' | 'stamina' | 'wind', MeterView>;
  private readonly rows: { root: HTMLElement; left: HTMLElement; right: HTMLElement }[];
  private readonly chips = new Map<string, { root: HTMLElement; title: HTMLElement }>();
  private hurt = 0;
  private height = 0;
  /** Said once by a screen reader, while `meters.hp.gained` runs. */
  private news = '';

  constructor(
    private readonly style: UiConfig,
    private readonly buffs: BuffsConfig['kinds'],
  ) {
    this.root.setAttribute('role', 'group');
    this.root.setAttribute('aria-label', '狀態');
    this.meters = { hp: this.meter('hp', '生命'), stamina: this.meter('stamina', '力氣'), wind: this.meter('wind', '風能') };
    const rows = element('div', 'cs-rows');
    this.root.append(rows);
    this.rows = ['cs-altitude', 'cs-clock', 'cs-below'].map((name) => {
      const row = { root: element('div', `cs-row ${name}`), left: element('span', ''), right: element('span', '') };
      row.root.append(row.left, row.right);
      rows.append(row.root);
      return row;
    });
    for (const [keys, text] of HINTS) {
      const hint = document.createElement('span');
      hint.append(...keys.map(keycap), text);
      this.hints.append(hint);
    }
    this.hints.hidden = readHidden();
    this.hints.style.display = this.hints.hidden ? 'none' : '';
    this.edge.setAttribute('aria-hidden', 'true');
    this.alert.setAttribute('role', 'status');
    document.body.append(this.edge, this.root, this.chipBox, this.hints, this.alert);
    // Told when the panel's height changes, instead of asking for a layout in every frame.
    new ResizeObserver(() => (this.height = this.root.offsetHeight)).observe(this.root);
  }

  connect(bus: EventBus<GameEvents>): () => void {
    const flash = (m: MeterView) => () => (m.flash = this.style.flashTime);
    const { hp, stamina, wind } = this.meters;
    const offs = [
      bus.on('player:hurt', () => {
        this.hurt = 1;
        hp.flash = this.style.flashTime;
      }),
      bus.on('potion:drink', (e) => {
        hp.gained = this.style.gainTime;
        typeset(hp.gain, `+${Math.ceil(e.amount)}`);
        this.news = `喝下回血藥水，生命加 ${Math.ceil(e.amount)}`;
      }),
      bus.on('stamina:slip', flash(stamina)),
      bus.on('stamina:denied', flash(stamina)),
      bus.on('dash:denied', flash(wind)),
    ];
    return () => offs.forEach((off) => off());
  }

  /** Screen y under the panel, for what stands below it. */
  get bottom(): number {
    return this.place ? this.place.y + this.height * this.place.scale : this.style.top + this.height;
  }

  toggleHints(): void {
    this.hints.hidden = !this.hints.hidden;
    this.hints.style.display = this.hints.hidden ? 'none' : '';
    try {
      window.localStorage.setItem(HINTS_KEY, this.hints.hidden ? 'off' : 'on');
    } catch {
      // Blocked storage: the choice lasts until the tab closes.
    }
  }

  reset(): void {
    this.hurt = 0;
    for (const m of Object.values(this.meters)) {
      m.shown = m.trail = 1;
      m.gained = 0;
    }
  }

  /** `dt` in real seconds. */
  render(s: HudState, dt: number): void {
    const u = this.style;
    const view = hudView(s, u, this.buffs);
    this.drawMeter(this.meters.hp, view.hp, s.hp.max, dt);
    this.drawMeter(this.meters.stamina, view.stamina, s.stamina.max, dt);
    this.drawMeter(this.meters.wind, view.wind, s.energy.max, dt);
    const { ticks, fill } = this.meters.wind;
    style(ticks, '--step', `${s.energy.max > 0 ? clamp(s.dashCost / s.energy.max, 0.02, 1) * 100 : 100}%`);
    style(fill, 'opacity', s.energy.cooldown > 0 ? '0.6' : '1');

    this.drawRow(0, s.altitude[0], s.altitude[1], false);
    this.drawRow(1, `計時 ${formatTime(s.time)}`, seedCounter(s.seeds, s.seedTotal), false);
    this.drawRow(2, s.below, '', s.belowWarn);
    this.drawChips(view.chips);
    text(this.alert, [this.meters.hp.gained > 0 ? this.news : '', hudAlert(s, u)].filter(Boolean).join('，'));
    this.arrange();

    this.hurt *= Math.exp(-4 * dt);
    const danger = view.hp.low ? 0.45 * (1 - view.hp.share / Math.max(u.lowAt, 1e-3)) + 0.25 : 0;
    style(this.edge, 'opacity', (clamp(Math.max(this.hurt, danger), 0, 1) * clamp(u.hurtEdgeAlpha, 0, 1)).toFixed(2));
  }

  /** An empty value gives a style back to the style sheet. */
  private arrange(): void {
    const { place, chipPlace } = this;
    const scale = place ? `scale(${place.scale})` : '';
    style(this.root, '--cs-left', place ? `${place.x}px` : '');
    style(this.root, '--cs-top', place ? `${place.y}px` : '');
    style(this.root, 'transform-origin', place ? '0 0' : '');
    style(this.root, 'transform', scale);
    const onRight = chipPlace?.side === 'right';
    style(this.chipBox, 'top', `${Math.round(chipPlace?.top ?? this.bottom + 10)}px`);
    style(this.chipBox, 'left', chipPlace ? (onRight ? 'auto' : `${chipPlace.edge}px`) : '');
    style(this.chipBox, 'right', onRight ? `${chipPlace.edge}px` : '');
    style(this.chipBox, 'justify-items', onRight ? 'end' : '');
    style(this.chipBox, 'transform-origin', chipPlace ? `${chipPlace.side} top` : '');
    style(this.chipBox, 'transform', scale);
  }

  private meter(id: 'hp' | 'stamina' | 'wind', label: string): MeterView {
    const root = element('div', 'cs-meter');
    root.setAttribute('role', 'meter');
    root.setAttribute('aria-label', label);
    root.setAttribute('aria-valuemin', '0');
    const track = element('div', 'cs-track');
    const m: MeterView = { root, ghost: element('i', 'cs-ghost'), fill: element('i', 'cs-fill'), ticks: element('i', 'cs-ticks'), value: element('span', 'cs-value'), gain: element('span', 'cs-gain'), shown: 1, trail: 1, flash: 0, gained: 0 };
    track.append(m.ghost, m.fill);
    if (id === 'wind') track.append(m.ticks);
    m.gain.setAttribute('aria-hidden', 'true');
    root.append(iconElement(id), track, m.gain, m.value);
    this.root.append(root);
    return m;
  }

  private drawMeter(m: MeterView, to: Meter, max: number, dt: number): void {
    const ease = (rate: number) => (rate > 0 ? 1 - Math.exp(-rate * dt) : 1);
    m.shown += (to.share - m.shown) * ease(this.style.smoothing);
    // What was just lost stays behind for a moment.
    m.trail = Math.max(m.shown, m.trail + (to.share - m.trail) * ease(this.style.trail));
    m.flash = Math.max(m.flash - dt, 0);
    m.gained = Math.max(m.gained - dt, 0);
    style(m.root, '--c', to.color);
    style(m.fill, 'transform', `scaleX(${m.shown.toFixed(3)})`);
    style(m.ghost, 'transform', `scaleX(${m.trail.toFixed(3)})`);
    typeset(m.value, `${to.text} / ${to.max}`);
    m.root.classList.toggle('cs-low', to.low);
    m.root.classList.toggle('cs-flash', m.flash > 0);
    m.root.classList.toggle('cs-gained', m.gained > 0);
    attribute(m.root, 'aria-valuenow', to.text);
    attribute(m.root, 'aria-valuemax', String(Math.ceil(max)));
  }

  private drawRow(i: number, left: string, right: string, warn: boolean): void {
    const row = this.rows[i]!;
    typeset(row.left, left);
    typeset(row.right, right);
    style(row.root, 'display', left || right ? '' : 'none');
    row.root.classList.toggle('cs-warn', warn);
  }

  private drawChips(chips: readonly Chip[]): void {
    const keep = new Set(chips.map((c) => c.key));
    for (const [key, chip] of this.chips) {
      if (keep.has(key)) continue;
      chip.root.remove();
      this.chips.delete(key);
    }
    for (const c of chips) {
      let chip = this.chips.get(c.key);
      if (!chip) {
        chip = { root: element('div', c.bad ? 'cs-chip cs-bad' : 'cs-chip'), title: element('strong', '') };
        const icon = document.createElement('span');
        icon.append(iconElement(c.icon));
        const words = document.createElement('span');
        const detail = document.createElement('small');
        detail.textContent = c.detail;
        words.append(chip.title, detail);
        chip.root.append(icon, words);
        this.chipBox.append(chip.root);
        this.chips.set(c.key, chip);
      }
      typeset(chip.title, c.title);
      style(chip.root, '--c', c.color);
      style(chip.root, '--share', c.share.toFixed(3));
    }
  }
}

function element(tag: string, className: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = className;
  return e;
}

/** Writes to the page cost layout: only when something changed. */
function attribute(e: HTMLElement, name: string, value: string): void {
  if (e.getAttribute(name) !== value) e.setAttribute(name, value);
}

function text(e: HTMLElement, value: string): void {
  if (e.textContent !== value) e.textContent = value;
}

function style(e: HTMLElement, name: string, value: string): void {
  if (e.style.getPropertyValue(name) !== value) e.style.setProperty(name, value);
}

function readHidden(): boolean {
  try {
    return window.localStorage.getItem(HINTS_KEY) === 'off';
  } catch {
    return false;
  }
}
