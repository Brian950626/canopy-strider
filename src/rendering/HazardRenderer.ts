/**
 * What makes the climb dangerous, drawn every frame for what is in view (render.config.json
 * `hazardView`): leeches, horned beetles, wind hornets and falling rocks, each a dark outline
 * with a pale rim so that it stands out from bark and leaves.
 *
 * `overView` lies over the weather veil: leeches on the climber, and the lines that show where a
 * rock or lightning is about to come down, filling from the top as the time runs out.
 * warnDashes is the pure part.
 */
import { Graphics } from 'pixi.js';
import type { HazardsConfig, RenderConfig } from '../config';
import { lerpColor, parseHex } from '../core/Color';
import { TAU, clamp } from '../core/MathUtils';
import type { HazardState } from '../world/Hazards';
import type { ViewRect } from './AmbientParticles';

export type HazardStyle = RenderConfig['hazardView'];

/** Least length of a dash and its gap together, whatever the DevPanel says. */
const MIN_DASH = 8;
const LEECH_PARTS = 5;
/** Corners of the rock, as shares of its radius. */
const ROCK = [1, 0.82, 0.96, 0.78, 1, 0.88, 0.8, 0.98, 0.86] as const;

/** Dashes running down a line from `top` to `bottom`: pairs of y. */
export function warnDashes(top: number, bottom: number, time: number, s: Pick<HazardStyle, 'warnDash' | 'warnGap' | 'warnSpeed'>): [number, number][] {
  const dash = Math.max(s.warnDash, 0);
  const pitch = Math.max(dash + Math.max(s.warnGap, 0), MIN_DASH);
  const out: [number, number][] = [];
  for (let y = top - pitch + ((((time * s.warnSpeed - top) % pitch) + pitch) % pitch); y < bottom; y += pitch) {
    const [a, b] = [Math.max(y, top), Math.min(y + dash, bottom)];
    if (b > a) out.push([a, b]);
  }
  return out;
}

export class HazardRenderer {
  readonly view = new Graphics({ label: 'hazards' });
  readonly overView = new Graphics({ label: 'hazard-warnings' });

  constructor(
    private readonly style: HazardStyle,
    private readonly sizes: HazardsConfig,
  ) {}

  /** `strike`: lightning about to come down at x and `halfWidth` to both sides, 0..1 of its warning over; null: none. */
  render(states: readonly HazardState[], view: ViewRect, time: number, strike: { x: number; progress: number; halfWidth: number } | null): void {
    const g = this.view.clear();
    const over = this.overView.clear();
    let clinging = 0;
    for (const s of states) {
      const { kind } = s.spot;
      if (s.phase === 'cling') this.leech(over, s.x + (clinging % 2 ? 9 : -8), s.y - 6 + clinging++ * 11, this.sizes.leech.radius * 0.8, time, s.spot.id);
      if (kind === 'rockfall') this.rock(g, over, s, view, time);
      if (s.phase !== 'active' || kind === 'rockfall') continue;
      const margin = 80;
      if (s.x < view.left - margin || s.x > view.right + margin || s.y < view.top - margin || s.y > view.bottom + margin) continue;
      if (kind === 'leech') this.leech(g, s.x, s.y - this.sizes.leech.radius * 0.45, this.sizes.leech.radius, time, s.spot.id);
      else if (kind === 'beetle') this.beetle(g, s, time);
      else this.hornet(g, s, time);
    }
    if (strike) this.warning(over, strike.x, view.top, view.bottom, view.top, strike.progress, parseHex(this.style.strikeColor), time, strike.halfWidth);
  }

  /** A row of rings, thick in the middle, looping along like an inchworm. */
  private leech(g: Graphics, x: number, y: number, r: number, time: number, id: number): void {
    const s = this.style;
    const part = (i: number) => {
      const t = i / (LEECH_PARTS - 1);
      const lift = Math.sin(t * Math.PI) * r * (0.35 + 0.25 * Math.sin(time * 3 + id));
      return { x: x + (t - 0.5) * r * 2.1, y: y - lift, r: r * (0.34 + 0.22 * Math.sin(t * Math.PI)) };
    };
    const parts = Array.from({ length: LEECH_PARTS }, (_, i) => part(i));
    for (const p of parts) g.circle(p.x, p.y, p.r + s.outlineWidth);
    g.fill(parseHex(s.outline));
    for (const p of parts) g.circle(p.x, p.y, p.r);
    g.fill(parseHex(s.leech));
    for (const p of parts) g.ellipse(p.x, p.y + p.r * 0.35, p.r * 0.7, p.r * 0.35);
    g.fill(parseHex(s.leechBelly));
    for (const p of parts) g.ellipse(p.x - p.r * 0.2, p.y - p.r * 0.5, p.r * 0.4, p.r * 0.2);
    g.fill({ color: parseHex(s.rim), alpha: s.rimAlpha });
    const head = parts[LEECH_PARTS - 1]!;
    g.circle(head.x + head.r * 0.45, head.y - head.r * 0.1, r * 0.16).fill(parseHex(s.leechGlow));
  }

  private beetle(g: Graphics, b: HazardState, time: number): void {
    const s = this.style;
    const r = this.sizes.beetle.radius;
    const { x, y, dir } = b;
    const outline = parseHex(s.outline);
    for (let i = -1; i <= 1; i++) {
      const swing = Math.sin(time * 14 + i * 2) * r * 0.18;
      g.moveTo(x + i * r * 0.5, y + r * 0.25).lineTo(x + i * r * 0.75 + swing, y + r * 0.72);
    }
    g.stroke({ width: Math.max(r * 0.16, 1.5), color: parseHex(s.beetleLeg), cap: 'round' });
    // Horn: forward and up, forked at its end.
    const [hx, hy] = [x + dir * r * 0.95, y - r * 0.05];
    const horn = () =>
      g
        .moveTo(hx, hy)
        .quadraticCurveTo(hx + dir * r * 0.65, hy - r * 0.05, hx + dir * r * 0.7, hy - r * 0.75)
        .moveTo(hx + dir * r * 0.62, hy - r * 0.42)
        .lineTo(hx + dir * r * 1.02, hy - r * 0.62);
    horn().stroke({ width: r * 0.26 + s.outlineWidth, color: outline, cap: 'round', join: 'round' });
    horn().stroke({ width: r * 0.2, color: parseHex(s.beetleShine), cap: 'round', join: 'round' });
    const shell = (grow: number) => g.ellipse(x + dir * r * 0.78, y, r * 0.42 + grow, r * 0.42 + grow).ellipse(x - dir * r * 0.05, y - r * 0.12, r * 0.88 + grow, r * 0.62 + grow);
    shell(s.outlineWidth).fill(outline);
    shell(0).fill(parseHex(s.beetle));
    g.moveTo(x - dir * r * 0.05, y - r * 0.72).quadraticCurveTo(x - dir * r * 0.2, y - r * 0.1, x - dir * r * 0.1, y + r * 0.46).stroke({ width: 1.5, color: outline });
    g.ellipse(x + dir * r * 0.15, y - r * 0.42, r * 0.45, r * 0.13).fill({ color: parseHex(s.beetleShine), alpha: 0.8 });
    g.circle(x + dir * r * 0.95, y - r * 0.1, r * 0.09).fill(parseHex(s.rim));
  }

  private hornet(g: Graphics, b: HazardState, time: number): void {
    const s = this.style;
    const r = this.sizes.hornet.radius;
    const { x, y, dir } = b;
    const outline = parseHex(s.outline);
    const beat = Math.sin(time * s.wingSpeed + b.spot.id);
    const wing = (lean: number) => {
      const up = r * (0.95 + 0.45 * beat);
      g.moveTo(x, y - r * 0.3)
        .quadraticCurveTo(x - dir * r * (0.2 + lean), y - r * 0.4 - up, x - dir * r * (1.1 + lean), y - r * 0.25 - up * 0.75)
        .quadraticCurveTo(x - dir * r * 0.7, y - r * 0.35, x, y - r * 0.3);
    };
    wing(0.35);
    wing(0);
    g.fill({ color: parseHex(s.wing), alpha: clamp(s.wingAlpha, 0, 1) });
    const sting = () => g.poly([x - dir * r * 1.05, y + r * 0.02, x - dir * r * 1.6, y + r * 0.42, x - dir * r * 0.85, y + r * 0.4]);
    const body = (grow: number) => g.circle(x + dir * r * 0.72, y - r * 0.12, r * 0.36 + grow).ellipse(x - dir * r * 0.3, y + r * 0.08, r * 0.85 + grow, r * 0.48 + grow);
    sting().fill(outline);
    body(s.outlineWidth).fill(outline);
    body(0).fill(parseHex(s.hornet));
    for (const k of [-0.75, -0.35, 0.05]) {
      const h = Math.sqrt(Math.max(1 - ((k + 0.3) / 0.85) ** 2, 0)) * r * 0.46;
      g.rect(x + dir * r * k - r * 0.09, y + r * 0.08 - h, r * 0.18, h * 2);
    }
    g.fill(parseHex(s.hornetStripe));
    g.circle(x + dir * r * 0.86, y - r * 0.18, r * 0.12).fill(parseHex(s.leechGlow));
  }

  private rock(g: Graphics, over: Graphics, b: HazardState, view: ViewRect, time: number): void {
    const s = this.style;
    const c = this.sizes.rockfall;
    const { x, y } = b.spot;
    const [top, bottom] = [y - c.above, y + c.below];
    if (x < view.left - 80 || x > view.right + 80 || bottom < view.top || top > view.bottom) return;
    if (b.phase === 'warning') this.warning(over, x, top, bottom, view.top, clamp(b.time / Math.max(c.warning, 1e-3), 0, 1), parseHex(s.warnColor), time, c.radius);
    if (b.phase !== 'falling') return;
    const r = c.radius;
    const spin = b.y * 0.012;
    const corner = (share: number, grow: number) =>
      ROCK.flatMap((k, i) => {
        const a = spin + (i / ROCK.length) * TAU;
        return [b.x + Math.cos(a) * (r * k * share + grow), b.y + Math.sin(a) * (r * k * share + grow)];
      });
    // Dust it leaves behind.
    for (let i = 1; i <= 4; i++) g.circle(b.x + Math.sin(i * 2.4 + b.y * 0.02) * r * 0.5, b.y - i * r * 1.1, r * (0.42 - i * 0.07)).fill({ color: parseHex(s.rockLight), alpha: 0.3 - i * 0.05 });
    g.poly(corner(1, s.outlineWidth)).fill(parseHex(s.outline));
    g.poly(corner(1, 0)).fill(parseHex(s.rockShade));
    g.circle(b.x - r * 0.12, b.y - r * 0.14, r * 0.7).fill(parseHex(s.rock));
    g.ellipse(b.x - r * 0.28, b.y - r * 0.38, r * 0.34, r * 0.2).fill({ color: parseHex(s.rockLight), alpha: 0.9 });
  }

  /** A faint band and running dashes; the part that has filled up from the top is solid. */
  private warning(g: Graphics, x: number, top: number, bottom: number, viewTop: number, progress: number, color: number, time: number, halfWidth: number): void {
    const s = this.style;
    const alpha = clamp(s.warnAlpha, 0, 1) * (0.55 + 0.45 * progress);
    const from = Math.max(top, viewTop);
    if (bottom <= from) return;
    const dark = parseHex(s.outline);
    g.rect(x - halfWidth, from, halfWidth * 2, bottom - from).fill({ color, alpha: clamp(s.warnBand, 0, 1) * (0.5 + progress) });
    for (const [a, b] of warnDashes(from, bottom, time, s)) g.moveTo(x, a).lineTo(x, b);
    g.stroke({ width: s.warnWidth + 3, color: dark, alpha: alpha * 0.5, cap: 'round' });
    for (const [a, b] of warnDashes(from, bottom, time, s)) g.moveTo(x, a).lineTo(x, b);
    g.stroke({ width: s.warnWidth, color, alpha, cap: 'round' });
    g.moveTo(x, from).lineTo(x, from + (bottom - from) * progress).stroke({ width: s.warnWidth * 1.6, color: lerpColor(color, 0xffffff, 0.35), alpha, cap: 'round' });
    // The sign at the top: it blinks faster toward the end.
    const blink = 0.6 + 0.4 * Math.sin(time * (8 + 14 * progress));
    const y = Math.max(from, viewTop) + 34;
    const tri = (r: number) => g.poly([x, y - r, x + r * 0.95, y + r * 0.7, x - r * 0.95, y + r * 0.7]);
    tri(22).fill({ color: dark, alpha: 0.85 });
    tri(17).fill({ color, alpha: blink });
    g.rect(x - 1.6, y - 7, 3.2, 10).fill(dark);
    g.circle(x, y + 7.2, 2).fill(dark);
  }
}
