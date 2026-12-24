/**
 * Draws the WeatherSystem's state, all procedural:
 * - screen space: mist/fog veil (biome fog + mountain mist), slanted rain, snow drifting with the wind, lightning flash;
 * - world space: grass tufts on branch tops leaning with the gust warning, glints of water
 *   running down the trunk in the storm, crackling static sparks where lightning is about to strike, and
 *   the bolt itself.
 * Redrawn every frame, only for what is on screen.
 */
import { Container, Graphics } from 'pixi.js';
import type { RenderConfig, WeatherConfig } from '../config';
import { parseHex } from '../core/Color';
import { clamp, type Vec2 } from '../core/MathUtils';
import type { WindSampler } from '../physics/WindField';
import type { BiomeSample } from '../world/BiomeManager';
import type { TreeData } from '../world/TreeGenerator';
import type { WeatherSystem } from '../world/WeatherSystem';
import type { ViewRect } from './AmbientParticles';

/** Deterministic hash in [0, 1) for stable per-index randomness without a stream. */
function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Vertices of a bolt down the column at `x` from `top`. Each kinks about the column by at
 * most jitter/2 (never drifting), so the bolt shows where a strike counts; it ends on
 * `target` (the branch that took it, or the player it hit), kept above the view's bottom,
 * else at `bottom`. A target at or above `top` struck off screen: no vertices. Refills `out`.
 */
export function boltPath(x: number, top: number, bottom: number, segments: number, jitter: number, target: Vec2 | null, out: Vec2[]): Vec2[] {
  if (target && target.y <= top) {
    out.length = 0;
    return out;
  }
  const n = Math.max(1, Math.round(segments));
  const endY = target ? clamp(target.y, top, bottom) : bottom;
  const spread = Math.abs(jitter);
  out.length = n + 1;
  for (let i = 0; i <= n; i++) {
    const p = out[i] ?? (out[i] = { x: 0, y: 0 });
    p.x = i === 0 ? x : x + (hash(i + x) - 0.5) * spread;
    p.y = top + ((endY - top) * i) / n;
  }
  if (target) out[n]!.x = target.x;
  return out;
}

export class WeatherRenderer {
  readonly screenView = new Container({ label: 'weather-screen' });
  readonly worldView = new Container({ label: 'weather-world' });
  private readonly fog = new Graphics({ label: 'fog' });
  private readonly rain = new Graphics({ label: 'rain' });
  private readonly snow = new Graphics({ label: 'snow' });
  private readonly flash = new Graphics({ label: 'flash' });
  /** How far the wind has carried the flakes, px. */
  private drift = 0;
  private lastTime = 0;
  private readonly grass = new Graphics({ label: 'grass' });
  private readonly sheen = new Graphics({ label: 'wet-sheen' });
  private readonly bolt = new Graphics({ label: 'static-and-bolt' });
  private readonly boltPoints: Vec2[] = [];

  constructor(
    private readonly style: RenderConfig['weatherView'],
    private readonly weatherStyle: WeatherConfig,
  ) {
    this.screenView.addChild(this.fog, this.rain, this.snow, this.flash);
    this.worldView.addChild(this.sheen, this.grass, this.bolt);
  }

  render(
    weather: WeatherSystem,
    sample: BiomeSample,
    tree: TreeData,
    wind: WindSampler,
    view: ViewRect,
    screenW: number,
    screenH: number,
    time: number,
    /** Where the current bolt ends (the branch that took it, or the player), or null. */
    boltTarget: Vec2 | null = null,
  ): void {
    const s = this.style;
    const w = this.weatherStyle;
    const colors = { rain: parseHex(w.colors.rain), flash: parseHex(w.colors.flash), spark: parseHex(w.colors.spark), sheen: parseHex(w.colors.sheen), grass: parseHex(w.colors.grass) };

    // Fog veil: the biome's haze plus mountain mist.
    const fogAlpha = Math.min(s.fogMaxAlpha, sample.atmosphere.fogDensity + weather.mist * w.mist.density);
    this.fog.clear();
    if (fogAlpha > 0.005) this.fog.rect(0, 0, screenW, screenH).fill({ color: sample.palette.fog, alpha: fogAlpha });

    // Rain: streaks falling and slanting, count by storm intensity.
    const r = this.rain.clear();
    const drops = Math.round(s.rainCount * weather.storm * w.storm.rainDensity);
    for (let i = 0; i < drops; i++) {
      const x = (((hash(i) * screenW + time * w.storm.rainSpeed * w.storm.rainSlant) % screenW) + screenW) % screenW;
      const y = (hash(i + 0.5) * screenH + time * w.storm.rainSpeed * (0.8 + 0.4 * hash(i + 0.25))) % screenH;
      r.moveTo(x, y).lineTo(x - w.storm.rainSlant * s.rainLength, y - s.rainLength);
    }
    if (drops > 0) r.stroke({ width: s.rainWidth, color: colors.rain, alpha: s.rainAlpha * weather.storm });

    // Snow: flakes of three sizes, near ones faster, all carried along by the wind here.
    const f = this.snow.clear();
    const dt = clamp(time - this.lastTime, 0, 0.1);
    this.lastTime = time;
    const flakes = Math.round(s.snowCount * weather.snow);
    if (flakes > 0) {
      this.drift += wind.sample((view.left + view.right) / 2, (view.top + view.bottom) / 2, time).x * w.snow.drift * dt;
      for (let i = 0; i < flakes; i++) {
        const near = 0.5 + 0.25 * (i % 3);
        const x = (((hash(i) * screenW + this.drift * near + Math.sin(time * 0.9 + i) * 14) % screenW) + screenW) % screenW;
        const y = (hash(i + 0.5) * screenH + time * w.snow.fallSpeed * near) % screenH;
        f.circle(x, y, s.snowSize * near);
      }
      f.fill({ color: parseHex(w.colors.snow), alpha: s.snowAlpha });
    }

    // Lightning: static sparks during the warning, then a flash and a bolt.
    const lightning = weather.lightning;
    const b = this.bolt.clear();
    this.flash.clear();
    if (lightning.phase === 'warning') {
      const centreY = (view.top + view.bottom) / 2;
      const flicker = Math.floor(time * s.sparkFlicker);
      for (let i = 0; i < s.sparkCount; i++) {
        const sx = lightning.x + (hash(i + flicker) - 0.5) * s.sparkSpread;
        const sy = centreY + (hash(i * 3 + flicker) - 0.5) * (view.bottom - view.top) * 0.8;
        const a = hash(i * 7 + flicker) * Math.PI * 2;
        b.moveTo(sx, sy).lineTo(sx + Math.cos(a) * s.sparkLength * 0.5, sy + Math.sin(a) * s.sparkLength * 0.5).lineTo(sx + Math.cos(a + 0.8) * s.sparkLength, sy + Math.sin(a + 0.8) * s.sparkLength);
      }
      b.stroke({ width: s.sparkWidth, color: colors.spark, alpha: s.sparkAlpha * lightning.progress });
    } else if (lightning.phase === 'flash') {
      const fade = 1 - lightning.progress;
      this.flash.rect(0, 0, screenW, screenH).fill({ color: colors.flash, alpha: s.flashAlpha * fade });
      const points = boltPath(lightning.x, view.top, view.bottom, s.boltSegments, s.boltJitter, boltTarget, this.boltPoints);
      if (points.length >= 2) {
        b.moveTo(points[0]!.x, points[0]!.y);
        for (let i = 1; i < points.length; i++) b.lineTo(points[i]!.x, points[i]!.y);
        b.stroke({ width: s.boltWidth, color: colors.flash, alpha: fade });
      }
    }

    // Wet sheen: short glints of water running down the lit side of the trunk, never one white line.
    const sh = this.sheen.clear();
    if (weather.storm > 0.01 && s.sheenStroke > 0) {
      const paths = Math.max(0, Math.round(s.sheenPaths));
      for (let i = 1; i < tree.trunk.length; i++) {
        const [p, q] = [tree.trunk[i - 1]!, tree.trunk[i]!];
        if (Math.max(p.y, q.y) < view.top || Math.min(p.y, q.y) > view.bottom) continue;
        for (let k = 0; k < paths; k++) {
          const shine = Math.sin(p.altitude * 0.021 * (1 + k * 0.3) + time * s.sheenSpeed + k * 2.1) * Math.sin(p.altitude * 0.0083 + k * 4.7);
          if (shine < 0.15) continue;
          // sheenInset: 0 on the lit (left) edge, 1 at the trunk's centre line; the paths spread out from it.
          const u = -1 + s.sheenInset + k * s.sheenSpread;
          sh.moveTo(p.x + u * p.halfWidth, p.y).lineTo(q.x + u * q.halfWidth, q.y).stroke({ width: s.sheenStroke * (0.5 + 0.5 * shine), color: colors.sheen, alpha: w.storm.sheenAlpha * weather.storm * shine, cap: 'round' });
        }
      }
    }

    // Grass on branch tops, leaning toward the coming gust.
    const gr = this.grass.clear();
    for (const branch of tree.branches) {
      // Visible if any part of the branch is: all its points, so a crossbar's arch or a droop counts.
      let high = Infinity;
      let low = -Infinity;
      for (const p of branch.points) {
        high = Math.min(high, p.y);
        low = Math.max(low, p.y);
      }
      const margin = s.grassHeight;
      if (low < view.top - margin || high > view.bottom + margin) continue;
      const n = Math.max(0, Math.round(s.grassPerBranch));
      for (let k = 0; k < n; k++) {
        const idx = Math.min(branch.points.length - 1, Math.floor(((k + 0.5) / n) * branch.points.length));
        const p = branch.points[idx]!;
        const top = p.y - branch.widths[idx]! / 2;
        const tilt = weather.gustTilt(wind, p.x, top, time) + Math.sin(time * s.grassSwaySpeed + k + branch.id) * s.grassSway;
        gr.moveTo(p.x, top).lineTo(p.x + Math.sin(tilt) * s.grassHeight, top - Math.cos(tilt) * s.grassHeight);
      }
    }
    gr.stroke({ width: s.grassWidth, color: colors.grass, cap: 'round' });
  }
}
