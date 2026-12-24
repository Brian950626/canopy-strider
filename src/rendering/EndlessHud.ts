/**
 * Endless mode's climb HUD (screen space, render.config.json `endlessHud`; except for its `top`,
 * the bar's place, size and marks are `progressHud`'s, so both modes look alike). ProgressHud keeps the seed counter,
 * the clock and the banners; this draws what differs without a summit:
 * - the bar is a window of `span` px that slides with the climber (held at `playerAt` of it),
 *   tinted by the biomes it crosses, with the seeds in it;
 * - a line at the record to beat (a small arrow at the top while it is above the window), and
 *   the tick at this run's best;
 * - the cloud floor, the mist tide or the miasma filling the bar from below;
 * - two lines of text: altitude and record, and how far below the clouds or the tide are.
 */
import { Container, Graphics, Text } from 'pixi.js';
import type { RenderConfig } from '../config';
import { parseHex } from '../core/Color';
import { clamp } from '../core/MathUtils';
import type { FallSurface } from '../world/MistTide';
import type { SeedSpot } from '../world/SeedField';
import { HUD_BANDS, progressY } from './ProgressHud';

export type EndlessHudStyle = RenderConfig['endlessHud'];

/** Shortest window, whatever the DevPanel says. */
const MIN_SPAN = 500;

export interface HudWindow {
  from: number;
  to: number;
}

export interface EndlessReading {
  altitude: number;
  /** Highest this run. */
  bestAltitude: number;
  /** The altitude record this run started against; null before the first run. */
  record: number | null;
  /** The clouds or the tide below, if any. */
  below: Pick<FallSurface, 'cause' | 'altitude'> | null;
  seeds: readonly SeedSpot[];
  isCollected: (id: number) => boolean;
  /** Debug tools helped: the run sets no record. */
  assisted: boolean;
}

/** The altitudes the bar shows: from the swamp up, then sliding with the climber. */
export function hudWindow(altitude: number, span: number, playerAt: number): HudWindow {
  const length = Math.max(span, MIN_SPAN);
  const from = Math.max(altitude - length * clamp(playerAt, 0, 1), 0);
  return { from, to: from + length };
}

/** Screen y of an altitude on a bar from `bottom` to `top`, kept on the bar. */
export function windowY(altitude: number, w: HudWindow, top: number, bottom: number): number {
  return progressY(altitude - w.from, w.to - w.from, top, bottom);
}

/** Bands of `step` px at fixed altitudes, cut to the window; `index` names the altitude band. */
export function bandSlices(w: HudWindow, step: number): { index: number; from: number; to: number }[] {
  const slices: { index: number; from: number; to: number }[] = [];
  for (let index = Math.floor(w.from / step); index * step < w.to; index++) {
    slices.push({ index, from: Math.max(index * step, w.from), to: Math.min((index + 1) * step, w.to) });
  }
  return slices;
}

const BELOW = { clouds: '雲海', tide: '山嵐', miasma: '瘴氣' } as const;

/** How far below the clouds, the tide or the miasma are; `warn` within `warnGap`, once they are over the swamp. */
export function belowReadout(altitude: number, below: Pick<FallSurface, 'cause' | 'altitude'> | null, warnGap: number): { below: string; warn: boolean } {
  if (!below) return { below: '', warn: false };
  const name = BELOW[below.cause];
  const gap = Math.round(altitude - below.altitude);
  return { below: gap > 0 ? `${name}在下方 ${gap}` : `沒入${name}`, warn: below.altitude > 0 && gap < warnGap };
}

/** The two text lines; `warn` when what lies below, once over the swamp, is within `warnGap`. */
export function endlessReadout(r: EndlessReading, warnGap: number): { height: string; below: string; warn: boolean } {
  const best = Math.round(r.bestAltitude);
  const goal = r.record === null ? `最高 ${best}` : best > r.record && !r.assisted ? `新紀錄 ${best}` : `紀錄 ${r.record}`;
  const height = `海拔 ${Math.round(r.altitude)}    ${goal}`;
  return { height, ...belowReadout(r.altitude, r.below, warnGap) };
}

export class EndlessHud {
  readonly view = new Container({ label: 'endless-hud' });
  /** Biome bands: redrawn only when they move by half a pixel or change. */
  private readonly bands = new Graphics({ label: 'endless-bands' });
  private bandsKey = '';
  /** Colour per altitude band; sampling a biome builds a whole palette, so each is asked once. */
  private readonly colors = new Map<number, number>();
  private readonly fill = new Graphics({ label: 'endless-fill' });
  private readonly marks = new Graphics({ label: 'endless-marks' });
  private readonly height = new Text({ text: '' });
  private readonly below = new Text({ text: '' });

  constructor(
    private readonly style: EndlessHudStyle,
    private readonly shared: RenderConfig['progressHud'],
    /** Biome colour at an endless altitude. */
    private readonly colorAt: (altitude: number) => number,
  ) {
    this.refresh();
    this.view.addChild(this.bands, this.fill, this.marks, this.height, this.below);
  }

  /** Re-read fonts and colours (after a DevPanel edit), and sample the biomes again. */
  refresh(): void {
    const h = this.shared;
    this.height.style = { fontFamily: h.fontFamily, fontSize: h.fontSize, fill: h.textColor };
    this.below.style = { fontFamily: h.fontFamily, fontSize: h.fontSize, fill: h.textColor };
    this.colors.clear();
    this.bandsKey = '';
  }

  render(r: EndlessReading, screenH: number): void {
    const s = this.style;
    const h = this.shared;
    const top = s.top;
    const bottom = Math.max(top + 1, screenH - h.bottomMargin);
    const w = hudWindow(r.altitude, s.span, s.playerAt);
    this.drawBands(w, top, bottom);

    const fill = this.fill.clear();
    if (r.below && r.below.altitude > w.from) {
      const y = windowY(r.below.altitude, w, top, bottom);
      const color = parseHex({ tide: s.tideColor, clouds: s.cloudColor, miasma: s.miasmaColor }[r.below.cause]);
      fill.rect(h.x - s.fillWidth / 2, y, s.fillWidth, bottom - y).fill({ color, alpha: clamp(s.fillAlpha, 0, 1) });
    }

    const g = this.marks.clear();
    const seedColor = parseHex(h.seedColor);
    const emptyColor = parseHex(h.seedEmptyColor);
    for (const seed of r.seeds) {
      if (seed.altitude < w.from || seed.altitude > w.to) continue;
      const y = windowY(seed.altitude, w, top, bottom);
      if (r.isCollected(seed.id)) g.circle(h.x + h.seedOffset, y, h.seedRadius).fill(seedColor);
      else g.circle(h.x + h.seedOffset, y, h.seedRadius).stroke({ width: h.seedStroke, color: emptyColor });
    }
    if (r.bestAltitude >= w.from && r.bestAltitude <= w.to) {
      const y = windowY(r.bestAltitude, w, top, bottom);
      g.moveTo(h.x - h.bestWidth / 2, y).lineTo(h.x + h.bestWidth / 2, y).stroke({ width: h.bestStroke, color: parseHex(h.bestColor) });
    }
    if (r.record !== null && r.record >= w.from) {
      const color = parseHex(s.recordColor);
      if (r.record > w.to) {
        const size = Math.max(s.recordHintSize, 0);
        g.poly([h.x - size, top - size, h.x + size, top - size, h.x, top - size * 2.5]).fill(color);
      } else {
        const y = windowY(r.record, w, top, bottom);
        g.moveTo(h.x - s.recordWidth / 2, y).lineTo(h.x + s.recordWidth / 2, y).stroke({ width: s.recordStroke, color });
      }
    }
    g.circle(h.x, windowY(r.altitude, w, top, bottom), h.markerRadius).fill(parseHex(h.markerColor));

    const text = endlessReadout(r, s.warnGap);
    this.height.position.set(s.textX, s.textY);
    this.height.text = text.height;
    this.below.position.set(s.textX, s.textY + s.lineGap);
    this.below.text = text.below;
    this.below.tint = parseHex(text.warn ? s.warnColor : '#ffffff');
  }

  private drawBands(w: HudWindow, top: number, bottom: number): void {
    const h = this.shared;
    const pxPerAltitude = (bottom - top) / (w.to - w.from);
    const key = `${Math.round(w.from * pxPerAltitude * 2)}|${w.to - w.from}|${h.x}|${top}|${bottom}|${h.width}|${h.cornerRadius}|${h.trackColor}|${h.trackAlpha}|${h.bandAlpha}`;
    if (key === this.bandsKey) return;
    this.bandsKey = key;
    const b = this.bands.clear();
    b.roundRect(h.x - h.width / 2, top, h.width, bottom - top, h.cornerRadius).fill({ color: parseHex(h.trackColor), alpha: h.trackAlpha });
    const step = (w.to - w.from) / HUD_BANDS;
    const inner = Math.max(h.width - 2, 0);
    for (const slice of bandSlices(w, step)) {
      const y = windowY(slice.to, w, top, bottom);
      let color = this.colors.get(slice.index);
      if (color === undefined) this.colors.set(slice.index, (color = this.colorAt((slice.index + 0.5) * step)));
      b.rect(h.x - inner / 2, y, inner, windowY(slice.from, w, top, bottom) - y).fill({ color, alpha: h.bandAlpha });
    }
  }
}
