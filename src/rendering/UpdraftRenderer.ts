/**
 * The open gaps' updrafts, made visible: thin arrows rising up each steady column, so a
 * climber at a launch deck can see where to glide in and ride up. Drawn every frame for the
 * columns in view (render.config.json `updraftView`); updraftWisps is the pure part.
 * (AirflowSight is the unlockable ability around the glider; WindRenderer the debug grid.)
 */
import { Graphics } from 'pixi.js';
import type { RenderConfig } from '../config';
import { parseHex } from '../core/Color';
import { clamp } from '../core/MathUtils';
import type { Updraft } from '../physics/WindField';
import { arrowHead, type ArrowHead } from './AirflowSight';
import type { ViewRect } from './AmbientParticles';

export interface Wisp {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  alpha: number;
}

type UpdraftViewSettings = RenderConfig['updraftView'];

// Safety caps against degenerate DevPanel values, not tuning parameters.
const MAX_STREAKS = 24;
const MIN_SPACING = 20;
/** How fast a streak sways along its height (radians per px of altitude). */
const WAVE_RATE = 0.012;

/** Fill `out` (reusing its objects) with the rising dashes of one column at `time`. */
export function updraftWisps(u: Updraft, groundY: number, time: number, s: UpdraftViewSettings, out: Wisp[]): Wisp[] {
  if (u.strength <= 0 || s.dashLength <= 0) {
    out.length = 0; // no lift to show, or nothing to draw
    return out;
  }
  const streaks = clamp(Math.round(s.streaks), 0, MAX_STREAKS);
  const spacing = Math.max(s.dashSpacing, MIN_SPACING);
  const length = clamp(s.dashLength, 0, spacing);
  const bottom = u.baseAltitude;
  const top = u.baseAltitude + u.height;
  const fade = Math.max(clamp(s.edgeFade, 0, 0.5) * u.height, 1);
  const sway = Math.min(Math.max(s.wave, 0), u.radius * (1 - clamp(s.spread, 0, 1)));
  let n = 0;
  for (let i = 0; i < streaks; i++) {
    const across = (streaks > 1 ? i / (streaks - 1) - 0.5 : 0) * 2 * u.radius * clamp(s.spread, 0, 1);
    // Each streak runs a little out of step with its neighbours.
    const phase = ((time * s.speed + i * spacing * 0.37) % spacing + spacing) % spacing;
    for (let a = bottom + phase; a + length <= top; a += spacing) {
      const mid = a + length / 2;
      const edge = Math.min(mid - bottom, top - mid);
      const k = out[n] ?? (out[n] = { x0: 0, y0: 0, x1: 0, y1: 0, alpha: 0 });
      k.x0 = u.x + across + Math.sin(a * WAVE_RATE + i) * sway;
      k.y0 = groundY - a;
      k.x1 = u.x + across + Math.sin((a + length) * WAVE_RATE + i) * sway;
      k.y1 = groundY - (a + length);
      k.alpha = clamp(s.alpha, 0, 1) * clamp(edge / fade, 0, 1);
      if (k.alpha > 0) n++;
    }
  }
  out.length = n;
  return out;
}

export class UpdraftRenderer {
  readonly view = new Graphics({ label: 'gap-updrafts' });
  private readonly wisps: Wisp[] = [];
  private readonly head: ArrowHead = { lx: 0, ly: 0, rx: 0, ry: 0 };

  constructor(private readonly style: UpdraftViewSettings) {}

  /** Redraw the columns that overlap the view; `time` is simulation time. */
  render(updrafts: readonly Updraft[], groundY: number, view: ViewRect, time: number): void {
    const g = this.view.clear();
    const s = this.style;
    const color = parseHex(s.color);
    const halo = parseHex(s.haloColor);
    const h = this.head;
    for (const u of updrafts) {
      const topY = groundY - (u.baseAltitude + u.height);
      const bottomY = groundY - u.baseAltitude;
      if (u.x + u.radius < view.left || u.x - u.radius > view.right || bottomY < view.top || topY > view.bottom) continue;
      for (const w of updraftWisps(u, groundY, time, s, this.wisps)) {
        // A tail that swells toward an open arrowhead, over a dark edge that keeps it readable in fog.
        arrowHead(w, s.headLength, s.headAngle, h);
        const tip = () => g.moveTo(h.lx, h.ly).lineTo(w.x1, w.y1).lineTo(h.rx, h.ry);
        tip().stroke({ width: s.width * 0.6 + s.haloWidth, color: halo, alpha: w.alpha * clamp(s.haloAlpha, 0, 1), cap: 'round', join: 'round' });
        g.poly([w.x0, w.y0, w.x1 - s.width / 2, w.y1, w.x1 + s.width / 2, w.y1]).fill({ color, alpha: w.alpha * 0.7 });
        tip().stroke({ width: s.width * 0.6, color, alpha: w.alpha, cap: 'round', join: 'round' });
      }
    }
  }
}
