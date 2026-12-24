import type { TilingSprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { lerpColor, parseHex } from '../../src/core/Color';
import { foliage, FOLIAGE_KINDS, leafCover, sprigsOf } from '../../src/rendering/Foliage';
import { hazeCover, HazeRenderer, hazeSheets } from '../../src/rendering/HazeRenderer';
import { grainAt, hazeAt, tileNoise } from '../../src/rendering/NoiseTextures';
import { BiomeManager } from '../../src/world/BiomeManager';
import { contrastRatio } from '../helpers/contrast';

describe('noise textures', () => {
  const steps = Array.from({ length: 41 }, (_, i) => i / 40);

  it('meet themselves on every side, so that a repeat has no seam', () => {
    for (const t of steps) {
      expect(tileNoise(0, t, 5, 7, 3)).toBeCloseTo(tileNoise(1, t, 5, 7, 3), 9);
      expect(tileNoise(t, 0, 5, 7, 3)).toBeCloseTo(tileNoise(t, 1, 5, 7, 3), 9);
      expect(grainAt(0, t)).toBeCloseTo(grainAt(1, t), 9);
      expect(hazeAt(0, t)).toBeCloseTo(hazeAt(1, t), 9);
      expect(hazeAt(t, 0)).toBeCloseTo(0, 9); // clear above and below: no edge where a sheet repeats
      expect(hazeAt(t, 1)).toBeCloseTo(0, 9);
    }
  });

  it('have grain that shows without blackening the wood, and haze with clear air in it', () => {
    const all = steps.flatMap((u) => steps.map((v) => [grainAt(u, v), hazeAt(u, v)] as const));
    const [grain, haze] = [all.map(([g]) => g), all.map(([, h]) => h)];
    expect(Math.min(...grain)).toBeGreaterThan(0.5);
    expect(Math.max(...grain)).toBeLessThanOrEqual(1);
    expect(Math.max(...grain) - Math.min(...grain)).toBeGreaterThan(0.2);
    expect(Math.min(...haze)).toBe(0);
    expect(Math.max(...haze)).toBeGreaterThan(0.7);
  });
});

describe('the haze between background and tree', () => {
  const { render, biomes } = createConfig();

  it('is several thin sheets, nearer ones bigger and faster', () => {
    const sheets = hazeSheets(render.haze);
    expect(sheets.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < sheets.length; i++) {
      expect(sheets[i]!.factor).toBeGreaterThan(sheets[i - 1]!.factor);
      expect(sheets[i]!.tileWidth).toBeGreaterThan(sheets[i - 1]!.tileWidth);
    }
    for (const s of sheets) expect(s.alpha).toBeLessThanOrEqual(0.35);
  });

  it('leaves the edge of a branch at 3:1 or better against the thickest mist, in every biome', () => {
    const { assets } = createConfig();
    const manager = new BiomeManager(biomes);
    for (const altitude of [150, 3300, 5700, 8400]) {
      const { palette, atmosphere } = manager.sample(altitude);
      const thick = Math.min(render.haze.density + atmosphere.fogDensity * render.haze.fogGain + render.haze.mistGain, 1);
      const mist = lerpColor(palette.background, palette.fog, render.haze.fogMix);
      const behind = lerpColor(palette.background, mist, hazeCover(render.haze) * thick);
      const edge = lerpColor(palette.trunkHighlight, 0xffffff, assets.foreground.edgeLight);
      expect(contrastRatio(edge, behind), `at ${altitude}`).toBeGreaterThan(3);
    }
  });

  it('covers the screen, moves with the camera and thickens in mist', () => {
    const haze = new HazeRenderer(render.haze);
    const sample = new BiomeManager(biomes).sample(3300);
    haze.render(1280, 720, 0, 3300, sample, 0);
    const sprites = haze.view.children as TilingSprite[];
    expect(sprites.map((s) => [s.width, s.height])).toEqual(sprites.map(() => [1280, 720]));
    const [x, alpha] = [sprites[0]!.tilePosition.x, sprites[0]!.alpha];
    haze.render(1280, 720, 400, 3300, sample, 0, 1);
    expect(sprites[0]!.tilePosition.x).toBeLessThan(x);
    expect(sprites[0]!.alpha).toBeGreaterThan(alpha);
  });
});

describe('foliage', () => {
  it('keeps every leaf inside its texture, whose rim stays clear', () => {
    for (let kind = 0; kind < FOLIAGE_KINDS; kind++) {
      for (const { x, y, angle, length } of sprigsOf(kind)) {
        for (const at of [0, 1]) {
          expect(Math.abs(x + Math.cos(angle) * length * at)).toBeLessThan(1);
          expect(Math.abs(y + Math.sin(angle) * length * at)).toBeLessThan(1);
        }
      }
    }
  });

  it('has leaves that are pointed, solid in the middle and softer when asked', () => {
    const leaf = { x: 0, y: 0, angle: 0, length: 1 };
    expect(leafCover(leaf, 0.35, 0, 0.02)).toBe(1);
    expect(leafCover(leaf, 0.35, 0.4, 0.02)).toBe(0);
    expect(leafCover(leaf, 0.98, 0.05, 0.02)).toBe(0);
    expect(leafCover(leaf, -0.01, 0, 0.02)).toBe(0);
    const edge = [0.19, 0.21, 0.23, 0.25].map((y) => leafCover(leaf, 0.35, y, 0.12));
    expect(edge.some((c) => c > 0 && c < 1)).toBe(true);
  });

  it('is made once for each kind and softness', () => {
    expect(foliage(1, 0.2)).toBe(foliage(1 + FOLIAGE_KINDS, 0.21));
    expect(foliage(1, 0.2)).not.toBe(foliage(2, 0.2));
  });
});

describe('colours in render.config.json', () => {
  it('are all readable', () => {
    for (const section of Object.values(createConfig().render)) {
      for (const value of Object.values(section)) if (typeof value === 'string' && value.startsWith('#')) expect(Number.isFinite(parseHex(value))).toBe(true);
    }
  });
});
