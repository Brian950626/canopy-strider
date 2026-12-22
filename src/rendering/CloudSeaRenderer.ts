/**
 * The sea of clouds under an endless climb (render.config.json `cloudSea`), world space: once
 * the swamp's chunk is recycled, the world below the lowest kept chunk is clouds, and falling
 * into them ends the run. A rolling crest at the floor altitude and a solid body down to the
 * bottom of the view, with soft puffs along the crest. cloudSeaSurface is the pure part.
 */
import { Graphics } from 'pixi.js';
import type { RenderConfig } from '../config';
import { parseHex } from '../core/Color';
import { TAU, clamp } from '../core/MathUtils';
import type { ViewRect } from './AmbientParticles';

export type CloudSeaStyle = RenderConfig['cloudSea'];

// Safety bounds against DevPanel typos, not tuning parameters.
const MIN_STEP = 4;
const MAX_POINTS = 2000;
const MAX_PUFFS = 200;

/** World y of the cloud crest at x: the floor rolling by waveHeight, drifting with time. */
export function cloudSeaSurface(x: number, floorY: number, time: number, s: CloudSeaStyle): number {
  if (!(s.waveLength > 0) || !(s.waveHeight > 0)) return floorY;
  const k = TAU / s.waveLength;
  const drift = time * s.waveSpeed;
  // Two waves (the second half as long, a third as high) so the crest never looks ruled.
  const wave = (Math.sin(k * (x - drift)) * 0.75 + Math.sin(2 * k * (x + drift * 0.6) + 1.3) * 0.25) * s.waveHeight;
  return floorY + clamp(wave, -s.waveHeight, s.waveHeight);
}

export class CloudSeaRenderer {
  readonly view = new Graphics({ label: 'cloud-sea' });

  constructor(private readonly style: CloudSeaStyle) {}

  /** `floorY` (world y of the floor) or null when there is no cloud floor (the swamp is there). */
  render(floorY: number | null, view: ViewRect, time: number): void {
    const s = this.style;
    const g = this.view.clear();
    if (floorY === null || floorY - Math.max(s.waveHeight, 0) > view.bottom) return;
    const step = Math.max(s.step, MIN_STEP, (view.right - view.left) / MAX_POINTS);
    const crest: number[] = [];
    for (let x = view.left - step; x <= view.right + step; x += step) crest.push(x, cloudSeaSurface(x, floorY, time, s));
    const bottom = Math.max(view.bottom, floorY) + Math.max(s.waveHeight, 0);
    const body = [...crest, view.right + step, bottom, view.left - step, bottom];
    g.poly(body).fill({ color: parseHex(s.color), alpha: clamp(s.alpha, 0, 1) });
    const spacing = Math.max(s.puffSpacing, (view.right - view.left) / MAX_PUFFS, MIN_STEP);
    const start = Math.floor(view.left / spacing) * spacing;
    for (let x = start; x <= view.right + spacing; x += spacing) {
      g.circle(x, cloudSeaSurface(x, floorY, time, s) + s.puffRadius * 0.4, Math.max(s.puffRadius, 0)).fill({ color: parseHex(s.crestColor), alpha: clamp(s.puffAlpha, 0, 1) });
    }
    g.moveTo(crest[0]!, crest[1]!);
    for (let i = 2; i < crest.length; i += 2) g.lineTo(crest[i]!, crest[i + 1]!);
    g.stroke({ width: Math.max(s.crestWidth, 0), color: parseHex(s.crestColor), alpha: clamp(s.crestAlpha, 0, 1) });
  }
}
