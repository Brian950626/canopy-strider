/**
 * Altitude bands of the greatwood (biomes.config.json): root swamp -> amber falls ->
 * misty storm spruce -> sunrise cloud summit.
 *
 * `sample(altitude)` returns the palette (as 0xRRGGBB numbers) and the atmosphere (fog,
 * god-ray intensity, particle densities) at that altitude. Inside a band everything is that
 * band's; across each band edge it blends linearly over `blendHeight` px centred on the
 * edge, so climbing (or a camera move) changes the world smoothly, never in a jump.
 * `bands` says which band's pictures belong there, for what share, and how far through it is.
 * The config is read on every call, so DevPanel edits show at once.
 */
import type { BiomeConfig, BiomesConfig } from '../config';
import { lerpColor, parseHex } from '../core/Color';
import { clamp, lerp } from '../core/MathUtils';

export type BiomePaletteKey = keyof BiomeConfig['palette'];
export type Atmosphere = BiomeConfig['atmosphere'];

/** A band's part in a sample. */
export interface BandShare {
  /** Its id in biomes.config.json. */
  id: string;
  /** 0..1; the shares of a sample add up to 1. */
  weight: number;
  /** Px of altitude it is in view, from the start of its fade in to the end of its fade out. */
  span: number;
  /** 0..1 through that span. */
  progress: number;
}

export interface BiomeSample {
  /** Band that contains the altitude. */
  index: number;
  name: string;
  /** 0 inside a band; 0..1 across an edge, from the lower band to the upper one. */
  blend: number;
  palette: Record<BiomePaletteKey, number>;
  atmosphere: Atmosphere;
  /** The bands this sample mixes, the lower one first. */
  bands: BandShare[];
}

/** The band with the largest share: the one a view shows most of. */
export function mainBand(bands: readonly BandShare[]): BandShare {
  return bands.reduce((a, b) => (b.weight > a.weight ? b : a));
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
    const share = (k: number, weight: number): BandShare => {
      const from = list[k]!.fromAltitude;
      const start = k > 0 ? from - edgeHalf(k - 1) : from;
      // Nothing is above the top band: it counts as high as the one below it.
      const below = k > 0 ? from - list[k - 1]!.fromAltitude : 0;
      const end = k + 1 < list.length ? from + width(k) + edgeHalf(k) : from + below + half;
      const span = Math.max(end - start, 1);
      return { id: list[k]!.id, weight, span, progress: clamp((altitude - start) / span, 0, 1) };
    };
    const at = list.indexOf(lower);
    const bands = lower === upper ? [share(at, 1)] : [share(at, 1 - t), share(at + 1, t)];
    return { index: i, name: current.name, blend: lower === upper ? 0 : t, palette, atmosphere, bands };
  }
}
