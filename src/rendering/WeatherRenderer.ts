/**
 * Draws the WeatherSystem's state, all procedural:
 * - screen space: mist/fog veil (biome fog + mountain mist), slanted rain, lightning flash;
 * - world space: grass tufts on branch tops leaning with the gust warning, a wet sheen down
 *   the trunk in the storm, crackling static sparks where lightning is about to strike, and
 *   the bolt itself.
 * Redrawn every frame, only for what is on screen.
 */
import { Container, Graphics } from 'pixi.js';
import type { RenderConfig, WeatherConfig } from '../config';
import { parseHex } from '../core/Color';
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

export class WeatherRenderer {
  readonly screenView = new Container({ label: 'weather-screen' });
  readonly worldView = new Container({ label: 'weather-world' });
  private readonly fog = new Graphics({ label: 'fog' });
  private readonly rain = new Graphics({ label: 'rain' });
  private readonly flash = new Graphics({ label: 'flash' });
  private readonly grass = new Graphics({ label: 'grass' });
  private readonly sheen = new Graphics({ label: 'wet-sheen' });
  private readonly bolt = new Graphics({ label: 'static-and-bolt' });

  constructor(
    private readonly style: RenderConfig['weatherView'],
    private readonly weatherStyle: WeatherConfig,
  ) {
    this.screenView.addChild(this.fog, this.rain, this.flash);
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
      let x = lightning.x;
      b.moveTo(x, view.top);
      const segments = Math.max(1, Math.round(s.boltSegments));
      for (let i = 1; i <= segments; i++) {
        x += (hash(i + lightning.x) - 0.5) * s.boltJitter;
        b.lineTo(x, view.top + ((view.bottom - view.top) * i) / segments);
      }
      b.stroke({ width: s.boltWidth, color: colors.flash, alpha: fade });
    }

    // Wet sheen: a glossy strip down the lit side of the trunk in the storm.
    const sh = this.sheen.clear();
    if (weather.storm > 0.01) {
      let started = false;
      for (const p of tree.trunk) {
        if (p.y < view.top - 50 || p.y > view.bottom + 50) continue;
        // sheenInset: 0 on the lit (left) edge, 1 at the trunk's centre line.
        const x = p.x - p.halfWidth * (1 - s.sheenInset) + Math.sin(time * 2 + p.altitude * 0.01) * 2;
        if (!started) sh.moveTo(x, p.y);
        else sh.lineTo(x, p.y);
        started = true;
      }
      if (started && s.sheenStroke > 0) sh.stroke({ width: s.sheenStroke, color: colors.sheen, alpha: w.storm.sheenAlpha * weather.storm });
    }

    // Grass on branch tops, leaning toward the coming gust.
    const gr = this.grass.clear();
    for (const branch of tree.branches) {
      // Visible if any part of the branch is: test the span between its base and its tip.
      const base = branch.points[0]!;
      const tip = branch.points[branch.points.length - 1]!;
      const margin = s.grassHeight;
      if (Math.max(base.y, tip.y) < view.top - margin || Math.min(base.y, tip.y) > view.bottom + margin) continue;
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
