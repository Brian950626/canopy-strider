/**
 * Biomes for endless mode: the classic biome bands (BiomeManager) at the classic altitude an
 * endless altitude maps to (EndlessWorld.classicAltitude), so every chunk climbs from the lower
 * forest through the mist and storm to the summit clouds. Across each seam the summit clouds
 * fade back into the lower forest over `seamBlend` px centred on it, never in a jump.
 * Same `sample` shape as BiomeManager, so the renderers take either.
 */
import type { EndlessConfig } from '../config';
import { lerpColor } from '../core/Color';
import { lerp } from '../core/MathUtils';
import type { BiomeManager, BiomePaletteKey, BiomeSample, Atmosphere } from './BiomeManager';
import { chunkBase, chunkIndexAt, classicAltitude, endlessCycle } from './EndlessWorld';

export class EndlessBiomes {
  constructor(
    private readonly classic: BiomeManager,
    private readonly e: EndlessConfig,
  ) {}

  sample(altitude: number): BiomeSample {
    const half = Math.max(this.e.seamBlend, 0) / 2;
    const k = chunkIndexAt(altitude + half, this.e); // the chunk whose seam may be near
    if (half > 0 && k >= 1) {
      const d = altitude - chunkBase(k, this.e);
      if (Math.abs(d) < half) {
        // Below the seam the climb is still at the top of a cycle; above it, back at cycleFrom.
        const cycle = endlessCycle(this.e);
        const lower = this.classic.sample(cycle.top + d);
        const upper = this.classic.sample(cycle.from + d);
        return mix(lower, upper, (d + half) / (2 * half));
      }
    }
    return this.classic.sample(classicAltitude(altitude, this.e));
  }
}

function mix(a: BiomeSample, b: BiomeSample, t: number): BiomeSample {
  const palette = {} as Record<BiomePaletteKey, number>;
  for (const key of Object.keys(a.palette) as BiomePaletteKey[]) palette[key] = lerpColor(a.palette[key], b.palette[key], t);
  const atmosphere = {} as Atmosphere;
  for (const key of Object.keys(a.atmosphere) as (keyof Atmosphere)[]) atmosphere[key] = lerp(a.atmosphere[key], b.atmosphere[key], t);
  const near = t < 0.5 ? a : b;
  const bands = [...a.bands.map((s) => ({ ...s, weight: s.weight * (1 - t) })), ...b.bands.map((s) => ({ ...s, weight: s.weight * t }))];
  return { index: near.index, name: near.name, blend: t, palette, atmosphere, bands };
}
