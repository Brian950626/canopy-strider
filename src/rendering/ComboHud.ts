/**
 * Flow combo HUD (screen space, top centre; render.config.json `comboHud`):
 * - while a chain of at least minLinks runs: the multiplier (gold, hot orange from
 *   hotMultiplier), the links and raw points, and a bar for the time left before it banks;
 * - each link pops the multiplier; a bank flashes "+score"; a drop shakes "連段中斷" in red;
 * - between chains, the climb's flow total, faint.
 * comboText and ComboFeedback are the pure parts.
 */
import { Container, Graphics, Text } from 'pixi.js';
import type { RenderConfig, UiConfig } from '../config';
import { parseHex } from '../core/Color';
import type { EventBus } from '../core/EventBus';
import type { GameEvents } from '../core/GameEvents';
import { clamp } from '../core/MathUtils';

export type ComboHudStyle = RenderConfig['comboHud'];

export interface ComboReading {
  links: number;
  multiplier: number;
  points: number;
  /** Share of linkTimeout left, 0..1. */
  timeLeft: number;
  total: number;
  /** Chains shorter than this are not shown (they would bank nothing). */
  minLinks: number;
}

/** The two lines of a running chain. */
export function comboText(r: Pick<ComboReading, 'links' | 'multiplier' | 'points'>): { title: string; detail: string } {
  return { title: `×${r.multiplier.toFixed(1)}`, detail: `風流連段 ${r.links} · ${Math.round(r.points)} 分` };
}

export interface ComboMessage {
  text: string;
  color: string;
  age: number;
}

/** Pop, shake and the bank/drop message, driven by combo events (pure state). */
export class ComboFeedback {
  /** 1 right after a link, decaying to 0. */
  pop = 0;
  /** 1 right after a drop, decaying to 0. */
  shake = 0;
  message: ComboMessage | null = null;

  constructor(private readonly style: ComboHudStyle) {}

  connect(bus: EventBus<GameEvents>): () => void {
    const offs = [
      bus.on('combo:link', () => (this.pop = 1)),
      bus.on('combo:bank', (e) => (this.message = { text: `+${e.score}`, color: this.style.bankColor, age: 0 })),
      bus.on('combo:drop', () => {
        this.message = { text: '連段中斷', color: this.style.dropColor, age: 0 };
        this.shake = 1;
      }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }

  /**
   * Message opacity, 0 when there is none: it starts at half strength so a bank reads on the
   * very frame it happens, is full after messageFade / 2, and fades out over the last messageFade.
   */
  get messageAlpha(): number {
    const m = this.message;
    if (!m) return 0;
    const life = Math.max(this.style.messageTime, 0);
    const fade = Math.max(this.style.messageFade, 1e-3);
    return clamp(Math.min(m.age / fade + 0.5, (life - m.age) / fade), 0, 1);
  }

  step(dt: number): void {
    const t = Math.max(dt, 0);
    this.pop *= Math.exp(-Math.max(this.style.popDecay, 0) * t);
    this.shake *= Math.exp(-Math.max(this.style.shakeDecay, 0) * t);
    if (this.message) {
      this.message.age += t;
      if (this.message.age >= Math.max(this.style.messageTime, 0)) this.message = null;
    }
  }

  reset(): void {
    this.pop = 0;
    this.shake = 0;
    this.message = null;
  }
}

export class ComboHud {
  readonly view = new Container({ label: 'combo-hud' });
  private readonly bar = new Graphics({ label: 'combo-bar' });
  private readonly title = new Text({ text: '' });
  private readonly detail = new Text({ text: '' });
  private readonly note = new Text({ text: '' });
  private readonly feedback: ComboFeedback;

  /** `ui`: the page's fonts and text colour, so that the canvas looks no different. */
  constructor(
    private readonly style: ComboHudStyle,
    private readonly ui: UiConfig,
  ) {
    this.feedback = new ComboFeedback(style);
    for (const t of [this.title, this.detail, this.note]) t.anchor.set(0.5, 0);
    this.applyStyle();
    this.view.addChild(this.bar, this.title, this.detail, this.note);
  }

  connect(bus: EventBus<GameEvents>): () => void {
    return this.feedback.connect(bus);
  }

  /** Re-read fonts and colours (after a DevPanel edit). */
  applyStyle(): void {
    const s = this.style;
    const { numberFont, bodyFont, text, track } = this.ui;
    const dropShadow = { color: track, alpha: 0.8, blur: 4, distance: 1, angle: Math.PI / 2 };
    this.title.style = { fontFamily: numberFont, fontSize: s.fontSize, fill: s.multiplierColor, fontWeight: '700', dropShadow };
    this.detail.style = { fontFamily: bodyFont, fontSize: s.detailFontSize, fill: text, fontWeight: '500', dropShadow };
    this.note.style = { fontFamily: numberFont, fontSize: s.fontSize, fill: text, fontWeight: '700', dropShadow };
  }

  reset(): void {
    this.feedback.reset();
  }

  /** `dt` in real seconds (the HUD keeps moving during hitstop); `at`: its middle and upper edge on a touch screen. */
  render(r: ComboReading, screenW: number, dt: number, at: { x: number; y: number } = { x: screenW / 2, y: this.style.y }): void {
    const s = this.style;
    const fb = this.feedback;
    fb.step(dt);
    const cx = at.x + Math.sin(fb.shake * 40) * fb.shake * Math.max(s.shake, 0);
    const running = r.links >= Math.max(r.minLinks, 1);
    const text = comboText(r);
    const hot = r.multiplier >= s.hotMultiplier;

    this.title.visible = running;
    this.detail.visible = running || r.total > 0;
    const g = this.bar.clear();
    if (running) {
      this.title.text = text.title;
      this.title.style.fill = hot ? s.hotColor : s.multiplierColor;
      this.title.scale.set(1 + Math.max(s.popScale, 0) * fb.pop);
      this.title.position.set(cx, at.y);
      this.detail.text = text.detail;
      this.detail.alpha = 1;
      const barY = at.y + s.fontSize + s.barGap;
      this.detail.position.set(cx, barY + s.barHeight + s.barGap);
      const w = Math.max(s.barWidth, 0);
      g.roundRect(cx - w / 2, barY, w, s.barHeight, s.barHeight / 2).fill({ color: parseHex(s.trackColor), alpha: s.trackAlpha });
      const fill = w * clamp(r.timeLeft, 0, 1);
      if (fill > 0) g.roundRect(cx - w / 2, barY, fill, s.barHeight, s.barHeight / 2).fill(parseHex(hot ? s.hotColor : s.barColor));
    } else if (r.total > 0) {
      this.detail.text = `風流 ${r.total}`;
      this.detail.alpha = s.totalAlpha;
      this.detail.position.set(at.x, at.y);
    }

    const m = fb.message;
    this.note.visible = m !== null;
    if (m) {
      this.note.text = m.text;
      this.note.style.fill = m.color;
      this.note.alpha = fb.messageAlpha;
      this.note.position.set(cx, at.y + (running ? s.fontSize * 2.6 : s.fontSize));
    }
  }
}
