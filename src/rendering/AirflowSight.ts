/**
 * 滑翔氣流視覺化 (unlocked by wind seeds): while gliding, short arrows flow around the
 * player along the wind, longer where it blows harder, and warm-coloured inside thermals,
 * so updrafts can be read at a glance. Streaks sit on a world-fixed lattice (they do not
 * swim with the player), drift downstream and fade out only near the rim of `radius`.
 * Each is a mint arrow over a dark halo, in normal blending: the halo keeps it readable on
 * the bright fog and rain of the high bands, and the arrowhead and hue tell it from rain.
 * airflowStreaks, edgeFade and arrowHead are the pure part; AirflowSight draws and fades.
 * (WindRenderer is the debug grid of the whole field; this is the in-game ability.)
 */
import { Graphics } from 'pixi.js';
import type { RenderConfig } from '../config';
import { parseHex } from '../core/Color';
import { clamp, type Vec2 } from '../core/MathUtils';
import type { WindSampler } from '../physics/WindField';

export interface Streak {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** 0..1 before the global fade. */
  alpha: number;
  thermal: boolean;
}

type AirflowSettings = RenderConfig['airflow'];

/** Safety floor for the lattice spacing, not a tuning value. */
const MIN_SPACING = 12;
const scratch: Vec2 = { x: 0, y: 0 };

/** Stable 0..1 per lattice cell, so neighbouring streaks are out of step. */
function cellPhase(i: number, j: number): number {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * 1 within the inner (1 - fade) of the radius, falling linearly to 0 at the radius.
 * fade 1 fades all the way from the centre; fade 0 is a hard edge.
 */
export function edgeFade(dist: number, radius: number, fade: number): number {
  if (dist >= radius) return 0;
  const band = clamp(fade, 0, 1) * radius;
  return band <= 0 ? 1 : clamp((radius - dist) / band, 0, 1);
}

export interface ArrowHead {
  lx: number;
  ly: number;
  rx: number;
  ry: number;
}

/** The two barb ends behind a streak's tip, `angle` off the shaft, no longer than the shaft. */
export function arrowHead(k: Pick<Streak, 'x0' | 'y0' | 'x1' | 'y1'>, length: number, angle: number, out: ArrowHead = { lx: 0, ly: 0, rx: 0, ry: 0 }): ArrowHead {
  const sx = k.x1 - k.x0;
  const sy = k.y1 - k.y0;
  const shaft = Math.hypot(sx, sy);
  const len = Math.min(Math.max(length, 0), shaft);
  if (len <= 0) {
    out.lx = out.rx = k.x1;
    out.ly = out.ry = k.y1;
    return out;
  }
  // Unit vector pointing back down the shaft, rotated each way by `angle`.
  const bx = -sx / shaft;
  const by = -sy / shaft;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  out.lx = k.x1 + (bx * c - by * s) * len;
  out.ly = k.y1 + (bx * s + by * c) * len;
  out.rx = k.x1 + (bx * c + by * s) * len;
  out.ry = k.y1 + (-bx * s + by * c) * len;
  return out;
}

/** Fill `out` (reusing its objects) with the streaks around (cx, cy) at `time`. */
export function airflowStreaks(wind: WindSampler, cx: number, cy: number, time: number, s: AirflowSettings, out: Streak[]): void {
  const spacing = Math.max(s.spacing, MIN_SPACING);
  const r = Math.max(s.radius, 0);
  let n = 0;
  for (let i = Math.ceil((cx - r) / spacing); i * spacing <= cx + r; i++) {
    for (let j = Math.ceil((cy - r) / spacing); j * spacing <= cy + r; j++) {
      const px = i * spacing;
      const py = j * spacing;
      const dist = Math.hypot(px - cx, py - cy);
      if (dist >= r) continue;
      const w = wind.sample(px, py, time, scratch);
      const speed = Math.hypot(w.x, w.y);
      if (speed < Math.max(s.minSpeed, 1e-6)) continue;
      const dx = w.x / speed;
      const dy = w.y / speed;
      const phase = (time * s.flowSpeed + cellPhase(i, j)) % 1;
      const along = (phase - 0.5) * s.travel;
      const len = clamp(speed * s.lengthScale, s.minLength, Math.max(s.minLength, s.maxLength));
      const x0 = px + dx * along;
      const y0 = py + dy * along;
      const k = out[n] ?? (out[n] = { x0: 0, y0: 0, x1: 0, y1: 0, alpha: 0, thermal: false });
      k.x0 = x0;
      k.y0 = y0;
      k.x1 = x0 + dx * len;
      k.y1 = y0 + dy * len;
      // Full strength inside the rim and brightest mid-travel, so streaks appear and vanish softly.
      k.alpha = clamp(s.alpha, 0, 1) * edgeFade(dist, r, s.edgeFade) * (0.3 + 0.7 * Math.sin(Math.PI * phase));
      k.thermal = wind.thermalLift(px, py, time) > s.thermalThreshold;
      n++;
    }
  }
  out.length = n;
}

export class AirflowSight {
  readonly view = new Graphics({ label: 'airflow-sight' });
  private readonly streaks: Streak[] = [];
  private shown = 0;
  /** Whether the Graphics still holds streaks; cleared once when hidden, not every frame. */
  private drawn = false;

  /** Reused barb ends, so drawing allocates nothing per streak. */
  private readonly head: ArrowHead = { lx: 0, ly: 0, rx: 0, ry: 0 };

  // Normal blending (not additive): the dark halo has to darken bright fog to frame the arrow.
  constructor(private readonly style: AirflowSettings) {}

  /** Fade toward shown while `active` (gliding with the ability), hidden otherwise. */
  update(dt: number, active: boolean): void {
    const rate = active ? this.style.fadeIn : this.style.fadeOut;
    // A rate of 0 (or less) means no fade: show or hide at once.
    if (rate <= 0) this.shown = active ? 1 : 0;
    else this.shown = clamp(this.shown + (active ? rate : -rate) * dt, 0, 1);
  }

  /** 0 hidden .. 1 fully shown. */
  get visibility(): number {
    return this.shown;
  }

  /** Streaks the last render drew (0 while hidden), for the DevPanel readout. */
  get streakCount(): number {
    return this.drawn ? this.streaks.length : 0;
  }

  render(wind: WindSampler, cx: number, cy: number, time: number): void {
    if (this.shown <= 0) {
      if (this.drawn) this.view.clear();
      this.drawn = false;
      return;
    }
    const g = this.view.clear();
    this.drawn = true;
    const s = this.style;
    airflowStreaks(wind, cx, cy, time, s, this.streaks);
    const color = parseHex(s.color);
    const warm = parseHex(s.thermalColor);
    const halo = parseHex(s.haloColor);
    const h = this.head;
    for (const k of this.streaks) {
      const a = k.alpha * this.shown;
      arrowHead(k, s.headLength, s.headAngle, h);
      // Shaft and head as one path, stroked twice: dark halo underneath, bright core on top.
      const path = () => g.moveTo(k.x0, k.y0).lineTo(k.x1, k.y1).moveTo(h.lx, h.ly).lineTo(k.x1, k.y1).lineTo(h.rx, h.ry);
      if (s.haloAlpha > 0 && s.haloWidth > 0) path().stroke({ width: s.haloWidth, color: halo, alpha: a * clamp(s.haloAlpha, 0, 1), cap: 'round', join: 'round' });
      path().stroke({ width: s.width, color: k.thermal ? warm : color, alpha: a, cap: 'round', join: 'round' });
    }
  }

  reset(): void {
    this.shown = 0;
    this.drawn = false;
    this.view.clear();
  }
}
