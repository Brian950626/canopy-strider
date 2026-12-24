import type { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createConfig } from '../../src/config';
import { cylinderShading, mergeBands } from '../../src/rendering/Shading';
import { softShapes } from '../../src/rendering/SoftShapes';

const style = () => createConfig().render.trunk;

describe('cylinderShading', () => {
  it('covers the width from edge to edge without gaps or overlaps', () => {
    const bands = cylinderShading(style());
    expect(bands[0]!.from).toBe(-1);
    expect(bands.at(-1)!.to).toBe(1);
    bands.slice(1).forEach((b, i) => expect(b.from).toBe(bands[i]!.to));
    for (const b of bands) expect(b.to).toBeGreaterThan(b.from);
  });

  it('is brightest where the light falls, and only gets darker away from it, down to the far edge', () => {
    const s = { ...style(), lightAt: -0.4 };
    const bands = cylinderShading(s);
    const lit = bands.findIndex((b) => b.from <= -0.4 && b.to > -0.4);
    const brightness = bands.map((b) => b.light - b.shade);
    for (let i = 1; i < bands.length; i++) {
      if (i < lit) expect(brightness[i]!, `band ${i}`).toBeGreaterThanOrEqual(brightness[i - 1]!);
      if (i > lit + 1) expect(brightness[i]!, `band ${i}`).toBeLessThanOrEqual(brightness[i - 1]!);
    }
    expect(bands[lit]!.light).toBeCloseTo(s.highlightAlpha, 2);
    expect(bands[lit]!.shade).toBeCloseTo(0, 2);
    expect(bands.at(-1)!.shade).toBeCloseTo(s.shadeAlpha, 1);
    expect(bands.at(-1)!.light).toBe(0);
  });

  it('stays usable with every slider at its end, or a bad value', () => {
    for (const lightAt of [-1, 0, 1]) {
      for (const shadeSteps of [0, 1, 9999, Number.NaN]) {
        const bands = cylinderShading({ ...style(), lightAt, shadeSteps, highlightFocus: 0 });
        expect(bands.length).toBeGreaterThan(1);
        expect(bands.length).toBeLessThanOrEqual(160);
        for (const b of bands) for (const v of [b.shade, b.light]) expect(v >= 0 && v <= 1, `${lightAt} ${shadeSteps}`).toBe(true);
      }
    }
  });
});

describe('mergeBands', () => {
  const bands = [0, 0.04, 0.11, 0.12, 0.19, 0.6].map((value, i) => ({ from: i, to: i + 1, value }));

  it('rounds to steps too small to see and joins neighbours that end up the same, leaving no gap', () => {
    const merged = mergeBands(bands, 0.1);
    expect(merged.map(({ from, to }) => [from, to])).toEqual([[0, 2], [2, 4], [4, 5], [5, 6]]);
    [0, 0.1, 0.2, 0.6].forEach((value, i) => expect(merged[i]!.value).toBeCloseTo(value, 9));
  });

  it('never rounds an opacity up past 1, which the graphics card would read as nearly clear', () => {
    for (const levels of [1, 3, 35]) expect(mergeBands([{ from: -1, to: 1, value: 1 }], 2 / levels)[0]!.value, `${levels}`).toBeLessThanOrEqual(1);
  });

  it('keeps every band when nothing may be rounded', () => {
    expect(mergeBands(bands, 0)).toEqual(bands);
    expect(mergeBands([], 0.5)).toEqual([]);
  });
});

describe('softShapes', () => {
  /** Opacity along a line from the middle of a texture to its right side. */
  const across = (texture: Texture) => {
    const { resource, width, height } = texture.source as unknown as { resource: Uint8Array; width: number; height: number };
    const row = Math.floor(height / 2) * width;
    return Array.from({ length: width / 2 }, (_, i) => resource[(row + width / 2 + i) * 4 + 3]!);
  };

  it('are solid inside and fade to nothing at the rim, half way at the real edge', () => {
    for (const softness of [0.3, 0.6, 1]) {
      const soft = softShapes(softness);
      for (const texture of [soft.disc, soft.bar]) {
        const alphas = across(texture);
        expect(alphas[0]).toBeGreaterThan(250);
        expect(alphas.at(-1)).toBeLessThan(4);
        for (let i = 1; i < alphas.length; i++) expect(alphas[i]!).toBeLessThanOrEqual(alphas[i - 1]!);
        const half = (alphas.findIndex((a) => a < 128) - 0.5) / alphas.length;
        expect(half * soft.grow, `${softness}`).toBeCloseTo(1, 1); // drawn this much bigger, it keeps its size
      }
    }
  });

  it('hold white in the amount of their opacity, as the graphics card expects', () => {
    const { resource } = softShapes(0.5).disc.source as unknown as { resource: Uint8Array };
    for (let i = 0; i < resource.length; i += 4) expect([resource[i], resource[i + 1], resource[i + 2]]).toEqual([resource[i + 3], resource[i + 3], resource[i + 3]]);
    expect(softShapes(0.5).disc.source.alphaMode).toBe('premultiplied-alpha');
  });

  it('are made once for each softness, whatever is asked for', () => {
    expect(softShapes(0.5)).toBe(softShapes(0.5));
    for (const bad of [-1, 0, 5, Number.NaN]) expect(Number.isFinite(softShapes(bad).grow), `${bad}`).toBe(true);
  });
});
