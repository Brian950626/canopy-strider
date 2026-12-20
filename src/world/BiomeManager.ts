/**
 * Altitude bands of the greatwood (biomes.config.json): root swamp -> amber falls ->
 * misty storm spruce -> sunrise cloud summit.
 *
 * `sample(altitude)` returns the palette (as 0xRRGGBB numbers) and the atmosphere (fog,
 * god-ray intensity, particle densities) at that altitude. Inside a band everything is that
 * band's; across each band edge it blends linearly over `blendHeight` px centred on the
 * edge, so climbing (or a camera move) changes the world smoothly, never in a jump.
 * The config is read on every call, so DevPanel edits show at once.
 */
import type { BiomeConfig, BiomesConfig } from '../config';
import { lerpColor, parseHex } from '../core/Color';
import { lerp } from '../core/MathUtils';

export type BiomePaletteKey = keyof BiomeConfig['palette'];
export type Atmosphere = BiomeConfig['atmosphere'];

export interface BiomeSample {
  /** Band that contains the altitude. */
  index: number;
  name: string;
  /** 0 inside a band; 0..1 across an edge, from the lower band to the upper one. */
  blend: number;
  palette: Record<BiomePaletteKey, number>;
  atmosphere: Atmosphere;
}

export class BiomeManager {
  constructor(private readonly config: BiomesConfig) {}

  sample(altitude: number): BiomeSample {
    const list = [...this.config.biomes].sort((a, b) => a.fromAltitude - b.fromAltitude);
    if (list.length === 0) throw new Error('biomes.config.json must define at least one biome');
    let i = 0;
    while (i + 1 < list.length && list[i + 1]!.fromAltitude <= altitude) i++;
    const current = list[i]!;
    const half = Math.max(this.config.blendHeight, 0) / 2;
    // Half-width of the blend at the edge above list[k]: never more than half of either band
    // it joins, so two blends can never overlap inside a band that is thinner than blendHeight.
    const width = (k: number) => (k + 1 < list.length ? list[k + 1]!.fromAltitude - list[k]!.fromAltitude : Infinity);
    const edgeHalf = (k: number) => Math.min(half, width(k) / 2, width(k + 1) / 2);

    let lower = current;
    let upper = current;
    let t = 0;
    const next = list[i + 1];
    const prev = list[i - 1];
    const up = next ? edgeHalf(i) : 0;
    const down = prev ? edgeHalf(i - 1) : 0;
    if (next && up > 0 && altitude > next.fromAltitude - up) {
      upper = next;
      t = (altitude - (next.fromAltitude - up)) / (2 * up);
    } else if (prev && down > 0 && altitude < current.fromAltitude + down) {
      lower = prev;
      t = (altitude - (current.fromAltitude - down)) / (2 * down);
    }

    const palette = {} as Record<BiomePaletteKey, number>;
    for (const key of Object.keys(current.palette) as BiomePaletteKey[]) {
      palette[key] = lerpColor(parseHex(lower.palette[key]), parseHex(upper.palette[key]), t);
    }
    const atmosphere = {} as Atmosphere;
    for (const key of Object.keys(current.atmosphere) as (keyof Atmosphere)[]) {
      atmosphere[key] = lerp(lower.atmosphere[key], upper.atmosphere[key], t);
    }
    return { index: i, name: current.name, blend: lower === upper ? 0 : t, palette, atmosphere };
  }
}
