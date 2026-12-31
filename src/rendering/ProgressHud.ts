/**
 * Climb HUD (screen space, render.config.json `progressHud`):
 * - a vertical start-to-summit bar on the left, tinted by the biome bands it crosses, with
 *   the player's marker, a tick at the best altitude of this climb and the summit star;
 * - each wind seed as a dot beside the bar at its altitude, filled once collected;
 * - a banner across the top when an ability unlocks (queued if several come at once).
 * The numbers (seeds, clock, altitude) are HudPanel's.
 */
import { Container, Graphics, Text, type TextStyleFontWeight } from 'pixi.js';
import type { RenderConfig, UiConfig } from '../config';
import { parseHex } from '../core/Color';
import { clamp } from '../core/MathUtils';
import type { SeedSpot } from '../world/SeedField';

type HudStyle = RenderConfig['progressHud'];

/** Bands drawn along the bar; enough for smooth biome blends, not a tuning value. */
export const HUD_BANDS = 48;

/** Altitude at the middle of band i of the bar (for colouring it by biome). */
export function hudBandAltitude(i: number, summit: number): number {
  return (summit * (i + 0.5)) / HUD_BANDS;
}

/** The seed counter: collected / total on a classic climb, just the count in endless mode (null). */
export function seedCounter(collected: number, total: number | null): string {
  return total === null ? `風之種子 ${collected}` : `風之種子 ${collected} / ${total}`;
}

/** m:ss.t, tenths truncated so 59.99 s never shows as 0:60.0. */
export function formatTime(seconds: number): string {
  const t = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const tenths = Math.floor(t * 10 + 1e-6);
  const m = Math.floor(tenths / 600);
  const s = Math.floor((tenths % 600) / 10);
  return `${m}:${String(s).padStart(2, '0')}.${tenths % 10}`;
}

/** Screen y on a bar from `bottom` (start) to `top` (summit) for an altitude. */
export function progressY(altitude: number, summit: number, top: number, bottom: number): number {
  if (summit <= 0) return top;
  return bottom - (bottom - top) * clamp(altitude / summit, 0, 1);
}

/** Screen y between band i - 1 and band i: whole pixels, so that the bands neither overlap nor leave a seam. */
export function bandEdge(i: number, top: number, bottom: number): number {
  return Math.round(bottom - ((bottom - top) * i) / HUD_BANDS);
}

/** Where the altitude bar goes instead of its place in the config (touch controls). */
export interface BarPlace {
  x: number;
  bottom: number;
}

export interface HudReading {
  altitude: number;
  bestAltitude: number;
  summit: number;
  seeds: readonly SeedSpot[];
  isCollected: (id: number) => boolean;
  /** Screen y the bar keeps under: the HUD panel's lower edge. */
  below?: number;
  bar?: BarPlace;
  /** Where the banner goes instead: its middle, and the width it has to fit in. */
  banner?: { x: number; y: number; width: number };
  /** HUD_BANDS biome colours, bottom to top (cached by the caller; see hudBandAltitude). */
  bandColors: readonly number[];
  /** Endless mode: EndlessHud draws the bar. */
  endless?: boolean;
}

export class ProgressHud {
  readonly view = new Container({ label: 'progress-hud' });
  /** Track and biome bands: redrawn only when they change, not every frame. */
  private readonly bands = new Graphics({ label: 'progress-bands' });
  private bandsKey = '';
  private bandsColors: readonly number[] | null = null;
  private readonly bar = new Graphics({ label: 'progress-bar' });
  private readonly banner: Text;
  private readonly queue: string[] = [];
  private bannerAge = Infinity;

  /** `ui`: the page's fonts. */
  constructor(
    private readonly style: HudStyle,
    private readonly ui: Pick<UiConfig, 'headingFont' | 'headingWeight'>,
  ) {
    this.banner = new Text({ text: '' });
    this.applyStyle();
    this.banner.anchor.set(0.5);
    this.banner.alpha = 0;
    this.view.addChild(this.bands, this.bar, this.banner);
  }

  /** Re-read fonts and text colours from the config (after a DevPanel edit). */
  applyStyle(): void {
    const s = this.style;
    this.banner.style = {
      fontFamily: this.ui.headingFont,
      fontSize: s.bannerFontSize,
      fill: s.bannerColor,
      fontWeight: String(this.ui.headingWeight) as TextStyleFontWeight,
      letterSpacing: s.bannerFontSize * 0.06,
      stroke: { color: s.trackColor, width: 5, join: 'round' },
    };
  }

  /** Show a banner (after any that are still showing). */
  announce(text: string): void {
    this.queue.push(text);
  }

  render(r: HudReading, screenW: number, screenH: number, dt: number): void {
    this.bands.visible = this.bar.visible = !r.endless;
    if (!r.endless) this.drawBar(r, screenH);
    this.updateBanner(r.banner, screenW, screenH, dt);
  }

  private drawBar(r: HudReading, screenH: number): void {
    const s = this.style;
    const top = Math.max(s.top, r.below ?? 0);
    const bottom = Math.max(top + 1, r.bar?.bottom ?? screenH - s.bottomMargin);
    const x = r.bar?.x ?? s.x;
    const key = `${x}|${top}|${bottom}|${s.width}|${s.cornerRadius}|${s.trackColor}|${s.trackAlpha}|${s.bandAlpha}`;
    if (key !== this.bandsKey || r.bandColors !== this.bandsColors) {
      this.bandsKey = key;
      this.bandsColors = r.bandColors;
      const b = this.bands.clear();
      b.roundRect(x - s.width / 2, top, s.width, bottom - top, s.cornerRadius).fill({ color: parseHex(s.trackColor), alpha: s.trackAlpha });
      const inner = Math.max(s.width - 2, 0);
      for (let i = 0; i < HUD_BANDS; i++) {
        const y = bandEdge(i + 1, top, bottom);
        b.rect(x - inner / 2, y, inner, bandEdge(i, top, bottom) - y).fill({ color: r.bandColors[i] ?? 0, alpha: s.bandAlpha });
      }
    }
    const g = this.bar.clear();

    const seedColor = parseHex(s.seedColor);
    const emptyColor = parseHex(s.seedEmptyColor);
    for (const seed of r.seeds) {
      const y = progressY(seed.altitude, r.summit, top, bottom);
      if (r.isCollected(seed.id)) g.circle(x + s.seedOffset, y, s.seedRadius).fill(seedColor);
      else g.circle(x + s.seedOffset, y, s.seedRadius).stroke({ width: s.seedStroke, color: emptyColor });
    }

    const best = progressY(r.bestAltitude, r.summit, top, bottom);
    g.moveTo(x - s.bestWidth / 2, best).lineTo(x + s.bestWidth / 2, best).stroke({ width: s.bestStroke, color: parseHex(s.bestColor) });
    g.star(x, top, 5, s.summitRadius, s.summitRadius / 2).fill(parseHex(s.summitColor));
    g.circle(x, progressY(r.altitude, r.summit, top, bottom), s.markerRadius).fill(parseHex(s.markerColor));
  }

  /** Drop any queued or showing banner (new climb). */
  reset(): void {
    this.queue.length = 0;
    this.bannerAge = Infinity;
    this.banner.alpha = 0;
  }

  private updateBanner(place: HudReading['banner'], screenW: number, screenH: number, dt: number): void {
    const s = this.style;
    this.bannerAge += dt;
    if (this.bannerAge >= s.bannerTime && this.queue.length > 0) {
      this.banner.text = this.queue.shift()!;
      this.bannerAge = 0;
    }
    const fade = Math.max(s.bannerFade, 1e-3);
    const age = this.bannerAge;
    this.banner.alpha = age >= s.bannerTime ? 0 : clamp(Math.min(age / fade, (s.bannerTime - age) / fade), 0, 1);
    this.banner.scale.set(1);
    if (!place) {
      this.banner.position.set(screenW / 2, screenH * s.bannerY);
    } else if (this.banner.alpha > 0) {
      this.banner.scale.set(Math.min(place.width / Math.max(this.banner.width, 1), 1));
      this.banner.position.set(place.x, place.y);
    }
  }
}
