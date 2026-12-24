/**
 * Air streams made visible (render.config.json `streamView`), in two layers:
 * - `view`, under the climber: the ribbon itself, a faint band that is thicker in its middle;
 * - `overView`, over the weather veil: thin arrows running along it the way it blows, each over a
 *   dark edge. The thicker the mist, rain or snow, the stronger they get, so in bad weather
 *   they are the signposts. The stream the climber is in turns warm.
 * The ribbon is only drawn again when what is in view changes, and its strips lie side by side, so
 * it covers each pixel once. streamArrows and ribbonStrips are the pure parts.
 */
import { Graphics } from 'pixi.js';
import type { RenderConfig } from '../config';
import { parseHex } from '../core/Color';
import { clamp, lerp } from '../core/MathUtils';
import { streamRadius, type AirStream } from '../world/AirStreams';
import { arrowHead, type ArrowHead } from './AirflowSight';
import type { ViewRect } from './AmbientParticles';

export type StreamStyle = RenderConfig['streamView'];

export interface StreamArrow {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Fades in and out at the ends of the stream. */
  alpha: number;
}

// Safety bounds against DevPanel values, not tuning parameters.
const MIN_SPACING = 30;
const MAX_LANES = 7;
const MAX_LAYERS = 6;
/** Share of the length over which arrows fade, at each end. */
const FADE = 0.12;

/** The arrows of one stream at `time`, moving along it; refills `out`. */
export function streamArrows(stream: AirStream, time: number, s: StreamStyle, out: StreamArrow[] = []): StreamArrow[] {
  const { points } = stream;
  const steps = points.slice(1).map((p, i) => Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y));
  const length = steps.reduce((sum, l) => sum + l, 0);
  const spacing = Math.max(s.spacing, MIN_SPACING);
  const lanes = clamp(Math.round(s.lanes), 1, MAX_LANES);
  let n = 0;
  for (let lane = 0; lane < lanes; lane++) {
    const across = lanes > 1 ? (lane / (lanes - 1)) * 2 - 1 : 0;
    const phase = (((time * s.speed + (lane * spacing) / lanes + stream.id * 37) % spacing) + spacing) % spacing;
    let i = 0;
    let before = 0;
    for (let at = phase; at < length; at += spacing) {
      while (i < steps.length - 1 && before + steps[i]! < at) before += steps[i++]!;
      const [a, b] = [points[i]!, points[i + 1]!];
      const u = steps[i]! > 0 ? (at - before) / steps[i]! : 0;
      const [dx, dy] = steps[i]! > 0 ? [(b.x - a.x) / steps[i]!, (b.y - a.y) / steps[i]!] : [1, 0];
      const t = at / length;
      const off = across * clamp(s.laneSpread, 0, 1) * streamRadius(stream, t);
      const [x, y] = [lerp(a.x, b.x, u) - dy * off, lerp(a.y, b.y, u) + dx * off];
      const k = out[n] ?? (out[n] = { x0: 0, y0: 0, x1: 0, y1: 0, alpha: 0 });
      k.x0 = x - dx * s.tail;
      k.y0 = y - dy * s.tail;
      k.x1 = x;
      k.y1 = y;
      k.alpha = clamp(Math.min(t, 1 - t) / FADE, 0, 1);
      n++;
    }
  }
  out.length = n;
  return out;
}

/**
 * The ribbon as strips side by side, from its edge to its middle: each as a pair of shares of the
 * half width (-1 to 1) and as thick as `layers` sheets of `alpha` would be there on top of each other.
 */
export function ribbonStrips(layers: number, alpha: number): { from: number; to: number; alpha: number }[] {
  const n = clamp(Math.round(layers), 0, MAX_LAYERS);
  const out: { from: number; to: number; alpha: number }[] = [];
  for (let k = n; k >= 1; k--) {
    const thick = 1 - (1 - clamp(alpha, 0, 1)) ** (n - k + 1);
    if (k === 1) out.push({ from: -1 / n, to: 1 / n, alpha: thick });
    else out.push({ from: -k / n, to: -(k - 1) / n, alpha: thick }, { from: (k - 1) / n, to: k / n, alpha: thick });
  }
  return out;
}

export class StreamRenderer {
  readonly view = new Graphics({ label: 'air-streams' });
  readonly overView = new Graphics({ label: 'air-stream-arrows' });
  private readonly arrows: StreamArrow[] = [];
  private readonly head: ArrowHead = { lx: 0, ly: 0, rx: 0, ry: 0 };
  /** What `view` shows now. */
  private ribbons: { streams: AirStream[]; look: string } = { streams: [], look: '' };

  constructor(private readonly style: StreamStyle) {}

  /** `murk`: how thick the weather is, 0..1. `inside`: the id of the climber's stream. */
  render(streams: readonly AirStream[], view: ViewRect, time: number, murk: number, inside: number | null): void {
    const s = this.style;
    const over = this.overView.clear();
    const halo = parseHex(s.haloColor);
    const alpha = lerp(clamp(s.alpha, 0, 1), clamp(s.murkAlpha, 0, 1), murk);
    const haloAlpha = lerp(clamp(s.haloAlpha, 0, 1), clamp(s.murkHaloAlpha, 0, 1), murk);
    const inView = streams.filter((stream) => stream.bottom >= view.top && stream.top <= view.bottom);
    this.drawRibbons(inView, inside);
    for (const stream of inView) {
      const active = stream.id === inside;
      const color = parseHex(active ? s.activeColor : s.color);
      for (const a of streamArrows(stream, time, s, this.arrows)) {
        if (a.alpha <= 0 || a.x1 < view.left - s.tail || a.x1 > view.right + s.tail || a.y1 < view.top - s.tail || a.y1 > view.bottom + s.tail) continue;
        const h = arrowHead(a, s.headLength, s.headAngle, this.head);
        const tip = () => over.moveTo(h.lx, h.ly).lineTo(a.x1, a.y1).lineTo(h.rx, h.ry);
        tip().stroke({ width: s.width + s.haloWidth, color: halo, alpha: a.alpha * haloAlpha, cap: 'round', join: 'round' });
        over.moveTo(a.x0, a.y0).lineTo(a.x1, a.y1).stroke({ width: s.width * 0.5, color, alpha: a.alpha * alpha * 0.5, cap: 'round' });
        tip().stroke({ width: s.width, color, alpha: a.alpha * alpha, cap: 'round', join: 'round' });
      }
    }
  }

  private drawRibbons(streams: AirStream[], inside: number | null): void {
    const s = this.style;
    const look = [s.bodyLayers, s.bodyAlpha, s.color, s.activeColor, streams.find((stream) => stream.id === inside)?.id].join();
    const was = this.ribbons;
    if (look === was.look && streams.length === was.streams.length && streams.every((stream, i) => stream === was.streams[i])) return;
    this.ribbons = { streams, look };
    this.view.clear();
    const strips = ribbonStrips(s.bodyLayers, s.bodyAlpha);
    for (const stream of streams) {
      const color = parseHex(stream.id === inside ? s.activeColor : s.color);
      for (const { from, to, alpha } of strips) if (alpha > 0) this.view.poly(band(stream, from, to)).fill({ color, alpha });
    }
  }
}

/** The outline of a strip of a stream, between two shares of its half width. */
function band(stream: AirStream, from: number, to: number): number[] {
  const { points } = stream;
  const last = points.length - 1;
  const left: number[] = [];
  const right: number[] = [];
  points.forEach((p, i) => {
    const [a, b] = [points[Math.max(i - 1, 0)]!, points[Math.min(i + 1, last)]!];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const r = streamRadius(stream, i / last);
    const [nx, ny] = [(-(b.y - a.y) / length) * r, ((b.x - a.x) / length) * r];
    left.push(p.x + nx * from, p.y + ny * from);
    right.unshift(p.x + nx * to, p.y + ny * to);
  });
  return [...left, ...right];
}
