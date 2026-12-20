/**
 * Wind energy HUD: a procedural glowing bar in screen space (add it to app.stage, not the
 * world, so camera shake never moves it).
 *
 * - The fill eases toward the real value (exponential smoothing in real time).
 * - Glow: a few stacked additive rounded rectangles behind the fill. No BlurFilter, so no
 *   render targets, padding clipping or zero-size filter bounds on WebGPU or WebGL.
 * - A tick every dashCost shows how many dashes are stored; the cooldown dims the fill.
 * - energy:refill flashes it white; dash:denied flashes it red and shakes it.
 * - When full, the glow pulses gently.
 *
 * Redrawn every frame: a handful of rectangles, so it costs next to nothing.
 */
import { Container, Graphics } from 'pixi.js';
import type { EnergyBarConfig, EnergyConfig } from '../config';
import type { EventBus } from '../core/EventBus';
import type { GameEvents } from '../core/GameEvents';

export interface EnergyReading {
  value: number;
  max: number;
  cooldown: number;
}

/** Never draw more ticks than this, whatever dashCost and max are. */
const MAX_TICKS = 50;
/** Denied shake: oscillations per second. */
const SHAKE_RATE = 55;
/** Below this the full-bar pulse is off (fraction of max). */
const FULL = 0.999;

export class EnergyBar {
  readonly view = new Container({ label: 'energy-bar' });
  private readonly glow = new Graphics({ label: 'glow' });
  private readonly bar = new Graphics({ label: 'bar' });
  private shown = 1;
  private flash = 0;
  private denied = 0;
  private time = 0;

  constructor(
    private readonly style: EnergyBarConfig,
    private readonly energy: Pick<EnergyConfig, 'dashCost'>,
  ) {
    this.glow.blendMode = 'add';
    this.view.addChild(this.glow, this.bar);
  }

  connect(bus: EventBus<GameEvents>): () => void {
    const offs = [bus.on('energy:refill', () => (this.flash = 1)), bus.on('dash:denied', () => (this.denied = 1))];
    return () => offs.forEach((off) => off());
  }

  /** Draw for this display frame; `cooldownTotal` is dash.cooldown, `seconds` the frame time. */
  render(reading: EnergyReading, cooldownTotal: number, seconds: number): void {
    const s = this.style;
    this.time += seconds;
    const target = reading.max > 0 ? Math.min(Math.max(reading.value / reading.max, 0), 1) : 0;
    // smoothing 0 means no smoothing; flashDecay 0 means no flash (not one that never fades).
    if (s.smoothing > 0) this.shown += (target - this.shown) * (1 - Math.exp(-s.smoothing * seconds));
    else this.shown = target;
    const decay = s.flashDecay > 0 ? Math.exp(-s.flashDecay * seconds) : 0;
    this.flash *= decay;
    this.denied *= decay;

    const shake = this.denied * s.deniedShake * Math.sin(this.time * SHAKE_RATE);
    this.view.position.set(s.x + shake, s.y);

    const w = s.width;
    const h = s.height;
    const r = Math.min(s.cornerRadius, h / 2);
    const fillW = w * this.shown;

    // Glow behind the fill, pulsing when full.
    const g = this.glow;
    g.clear();
    const pulse = target >= FULL ? 1 + s.pulseAmount * Math.sin(this.time * s.pulseSpeed * Math.PI * 2) : 1;
    const layers = Math.max(0, Math.round(s.glowLayers));
    if (fillW > 0.5) {
      for (let i = layers; i >= 1; i--) {
        const e = s.glowSpread * i;
        g.roundRect(-e, -e, fillW + 2 * e, h + 2 * e, r + e).fill({
          color: s.glowColor,
          alpha: Math.min((s.glowAlpha * pulse) / (i + 1), 1),
        });
      }
    }

    const b = this.bar;
    b.clear();
    b.roundRect(0, 0, w, h, r).fill({ color: s.trackColor, alpha: s.trackAlpha });
    if (this.denied > 0.01) b.roundRect(0, 0, w, h, r).fill({ color: s.deniedColor, alpha: this.denied * 0.6 });
    if (fillW > 0.5) {
      b.roundRect(0, 0, fillW, h, r).fill(s.fillColor);
      b.roundRect(0, h / 2, fillW, h / 2, Math.min(r, h / 4)).fill({ color: s.fillShade, alpha: 0.6 });
      if (reading.cooldown > 0 && cooldownTotal > 0) {
        b.roundRect(0, 0, fillW, h, r).fill({ color: s.trackColor, alpha: s.cooldownAlpha * Math.min(reading.cooldown / cooldownTotal, 1) });
      }
      if (this.flash > 0.01) b.roundRect(0, 0, fillW, h, r).fill({ color: s.flashColor, alpha: this.flash * 0.7 });
    }

    // A tick at every dashCost: how many dashes the bar holds.
    const cost = this.energy.dashCost;
    if (cost > 0 && reading.max > 0 && s.tickWidth > 0) {
      for (let k = 1; k * cost < reading.max && k <= MAX_TICKS; k++) {
        const x = (w * k * cost) / reading.max;
        b.rect(x - s.tickWidth / 2, 0, s.tickWidth, h).fill(s.tickColor);
      }
    }
  }

  destroy(): void {
    this.view.destroy({ children: true });
  }
}
