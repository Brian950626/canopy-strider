import { describe, expect, it } from 'vitest';
import { CLUMP_KINDS, CLUMP_SIZE, clumpLeaves, clumpPixels, leafClump, type LeafShape } from '../../src/rendering/LeafClumps';

const SHAPES: LeafShape[] = ['broad', 'swept'];

describe.each(SHAPES)('a clump of %s leaves', (shape) => {
  const { width, height } = CLUMP_SIZE[shape];
  const { body, rim } = clumpPixels(shape, 0);
  /** Opacity of `pixels` summed over the rows from..to (shares of the height). */
  const amount = (pixels: Uint8Array, from: number, to: number) => {
    let sum = 0;
    for (let y = Math.floor(from * height); y < Math.floor(to * height); y++) for (let x = 0; x < width; x++) sum += pixels[(y * width + x) * 4 + 3]!;
    return sum;
  };

  it('is solid in the middle and ends inside its texture', () => {
    expect(body[(Math.floor(height / 2) * width + Math.floor(width / 2)) * 4 + 3]).toBeGreaterThan(230);
    for (let x = 0; x < width; x++) for (const y of [0, height - 1]) expect(body[(y * width + x) * 4 + 3]).toBe(0);
    for (let y = 0; y < height; y++) for (const x of [0, width - 1]) expect(body[(y * width + x) * 4 + 3]).toBe(0);
  });

  it('has its light on top: brighter leaves above, and the lit rim only there', () => {
    const leaves = clumpLeaves(shape, 0);
    const mean = (of: typeof leaves) => of.reduce((sum, l) => sum + l.light, 0) / of.length;
    expect(mean(leaves.filter((l) => l.y < 0))).toBeGreaterThan(mean(leaves.filter((l) => l.y > 0)) + 0.2);
    expect(amount(rim, 0, 0.5)).toBeGreaterThan(amount(rim, 0.5, 1) * 8);
    expect(amount(rim, 0, 1)).toBeGreaterThan(0);
    expect(amount(rim, 0, 1)).toBeLessThan(amount(body, 0, 1) * 0.35); // an edge, not another body
  });

  it('is premultiplied: no channel is brighter than its opacity', () => {
    // One check for all of them: an `expect` for each of the 160,000 pixels timed out on a busy computer.
    for (const pixels of [body, rim]) expect(pixels.filter((v, i) => v > pixels[i | 3]!)).toHaveLength(0);
  });

  it('comes in different kinds, each made once', () => {
    expect(clumpLeaves(shape, 0)).not.toEqual(clumpLeaves(shape, 1));
    expect(leafClump(shape, 1)).toBe(leafClump(shape, 1 + CLUMP_KINDS));
    expect(leafClump(shape, 1).body).not.toBe(leafClump(shape, 2).body);
  });
});
