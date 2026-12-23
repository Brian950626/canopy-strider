import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { lerpColor, parseHex } from '../../src/core/Color';
import { BiomeManager } from '../../src/world/BiomeManager';

function make(blendHeight?: number) {
  const config = createConfig().biomes;
  if (blendHeight !== undefined) config.blendHeight = blendHeight;
  return { biomes: new BiomeManager(config), config };
}

describe('BiomeManager', () => {
  it('is the root swamp at the bottom', () => {
    const { biomes, config } = make();
    const s = biomes.sample(0);
    expect(s.index).toBe(0);
    expect(s.palette.background).toBe(parseHex(config.biomes[0]!.palette.background));
    expect(s.atmosphere.fogDensity).toBe(config.biomes[0]!.atmosphere.fogDensity);
  });

  it('is pure inside a band, away from its edges', () => {
    const { biomes, config } = make();
    const amber = config.biomes[1]!;
    const s = biomes.sample((amber.fromAltitude + config.biomes[2]!.fromAltitude) / 2);
    expect(s.index).toBe(1);
    expect(s.blend).toBe(0);
    expect(s.palette.trunk).toBe(parseHex(amber.palette.trunk));
  });

  it('blends linearly across a band edge over blendHeight', () => {
    const { biomes, config } = make(600);
    const [swamp, amber] = config.biomes;
    const edge = amber!.fromAltitude;
    expect(biomes.sample(edge - 300).palette.trunk).toBe(parseHex(swamp!.palette.trunk));
    expect(biomes.sample(edge + 300).palette.trunk).toBe(parseHex(amber!.palette.trunk));
    const mid = biomes.sample(edge);
    expect(mid.blend).toBeCloseTo(0.5, 12);
    expect(mid.palette.trunk).toBe(lerpColor(parseHex(swamp!.palette.trunk), parseHex(amber!.palette.trunk), 0.5));
    expect(mid.atmosphere.fogDensity).toBeCloseTo((swamp!.atmosphere.fogDensity + amber!.atmosphere.fogDensity) / 2, 12);
    expect(mid.atmosphere.petals).toBeCloseTo((swamp!.atmosphere.petals + amber!.atmosphere.petals) / 2, 12);
  });

  it('is the summit above the top band', () => {
    const { biomes, config } = make();
    const s = biomes.sample(1e6);
    expect(s.index).toBe(config.biomes.length - 1);
    expect(s.name).toBe(config.biomes[config.biomes.length - 1]!.name);
  });

  it('switches hard when blendHeight is 0', () => {
    const { biomes, config } = make(0);
    const edge = config.biomes[1]!.fromAltitude;
    expect(biomes.sample(edge - 0.1).index).toBe(0);
    expect(biomes.sample(edge).index).toBe(1);
  });

  it('reads colours live from the config', () => {
    const { biomes, config } = make();
    config.biomes[0]!.palette.background = '#123456';
    expect(biomes.sample(0).palette.background).toBe(0x123456);
  });

  it('stays continuous when blendHeight is wider than a band', () => {
    const config = createConfig().biomes;
    const amberHeight = config.biomes[2]!.fromAltitude - config.biomes[1]!.fromAltitude;
    config.blendHeight = amberHeight * 1.4; // wider than the whole amber falls band
    const biomes = new BiomeManager(config);
    let previous = biomes.sample(0).atmosphere.rayIntensity;
    let worst = 0; // the biggest 1 px jump, asserted once
    for (let altitude = 1; altitude <= config.biomes[3]!.fromAltitude + amberHeight; altitude++) {
      const rays = biomes.sample(altitude).atmosphere.rayIntensity;
      worst = Math.max(worst, Math.abs(rays - previous));
      previous = rays;
    }
    expect(worst).toBeLessThan(0.01);
  });

  it('names the bands it mixes, with shares that add up to 1', () => {
    const { biomes, config } = make(600);
    const edge = config.biomes[1]!.fromAltitude;
    expect(biomes.sample(edge + 400).bands.map((b) => [b.id, b.weight])).toEqual([['amberFalls', 1]]);
    const across = biomes.sample(edge + 150).bands;
    expect(across.map((b) => b.id)).toEqual(['rootSwamp', 'amberFalls']);
    expect(across[0]!.weight).toBeCloseTo(0.25, 12);
    expect(across[1]!.weight).toBeCloseTo(0.75, 12);
  });

  it('says how far through each band the climb is, from its fade in to its fade out', () => {
    const { biomes, config } = make(600);
    const from = config.biomes[1]!.fromAltitude;
    const to = config.biomes[2]!.fromAltitude;
    const amber = (altitude: number) => biomes.sample(altitude).bands.find((b) => b.id === 'amberFalls')!;
    expect(amber(from - 299).progress).toBeCloseTo(0, 2);
    expect(amber((from + to) / 2).progress).toBeCloseTo(0.5, 12);
    expect(amber(to + 299).progress).toBeCloseTo(1, 2);
    expect(amber(from).span).toBe(to - from + 600);
  });

  it('starts the lowest band at the ground and counts the top one as high as the band under it', () => {
    const { biomes, config } = make(600);
    const [, , third, top] = config.biomes;
    expect(biomes.sample(0).bands[0]!.progress).toBe(0);
    const height = top!.fromAltitude - third!.fromAltitude;
    expect(biomes.sample(top!.fromAltitude + 500).bands[0]!.span).toBe(300 + height + 300);
    expect(biomes.sample(1e6).bands[0]!.progress).toBe(1);
  });

  it('survives a config with a single biome', () => {
    const config = createConfig().biomes;
    config.biomes.length = 1;
    const [band] = new BiomeManager(config).sample(5000).bands;
    expect(band!.weight).toBe(1);
    expect(Number.isFinite(band!.progress)).toBe(true);
  });
});
