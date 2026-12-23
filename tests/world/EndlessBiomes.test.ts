import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { BiomeManager } from '../../src/world/BiomeManager';
import { EndlessBiomes } from '../../src/world/EndlessBiomes';
import { chunkBase, classicAltitude } from '../../src/world/EndlessWorld';

function make() {
  const c = createConfig();
  const classic = new BiomeManager(c.biomes);
  return { e: c.world.endless, classic, endless: new EndlessBiomes(classic, c.world.endless) };
}

/** Largest per-channel difference between two 0xRRGGBB colours. */
function colorGap(a: number, b: number): number {
  return Math.max(...[16, 8, 0].map((s) => Math.abs(((a >> s) & 0xff) - ((b >> s) & 0xff))));
}

describe('EndlessBiomes', () => {
  it('is the classic biome at every altitude away from a seam, cycle after cycle', () => {
    const { e, classic, endless } = make();
    for (const altitude of [100, 4000, 8000, chunkBase(1, e) + 2000, chunkBase(3, e) + 3500]) {
      expect(endless.sample(altitude)).toEqual(classic.sample(classicAltitude(altitude, e)));
    }
  });

  it('crosses each seam smoothly from the summit clouds back to the lower forest', () => {
    const { e, classic, endless } = make();
    for (const k of [1, 2, 5]) {
      const seam = chunkBase(k, e);
      const steps = 60;
      let prev = endless.sample(seam - e.seamBlend / 2 - 1);
      for (let i = 0; i <= steps; i++) {
        const now = endless.sample(seam - e.seamBlend / 2 + (e.seamBlend * i) / steps);
        for (const key of Object.keys(now.palette) as (keyof typeof now.palette)[]) {
          expect(colorGap(now.palette[key], prev.palette[key]), `${key} at seam ${k}`).toBeLessThanOrEqual(16);
        }
        prev = now;
      }
      expect(endless.sample(seam + e.seamBlend / 2 + 1).palette).toEqual(classic.sample(e.cycleFrom + e.seamBlend / 2 + 1).palette);
    }
  });

  it('mixes the bands across a seam: the summit fades into the band the next chunk starts in', () => {
    const { e, endless } = make();
    const { bands } = endless.sample(chunkBase(2, e) + e.seamBlend / 4);
    expect(bands.map((b) => b.id)).toEqual(['cloudSummit', 'amberFalls']);
    expect(bands[0]!.weight).toBeCloseTo(0.25, 12);
    expect(bands[1]!.weight).toBeCloseTo(0.75, 12);
    expect(bands[0]!.progress).toBeLessThan(1); // still moving, not stuck at the band's end
  });

  it('survives a zero seamBlend from the DevPanel', () => {
    const { e, endless } = make();
    e.seamBlend = 0;
    expect(Number.isFinite(endless.sample(chunkBase(1, e)).atmosphere.fogDensity ?? 0)).toBe(true);
  });
});
