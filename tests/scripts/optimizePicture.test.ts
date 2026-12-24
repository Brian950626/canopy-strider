import { describe, expect, it } from 'vitest';
import { clearHidden, difference, reduceColors, shrink } from '../../scripts/optimizePicture';
import { encodeIndexedPng } from '../../scripts/png';
import type { Raster } from '../../scripts/spriteSheet';

const raster = (width: number, height: number, ...pixels: number[][]): Raster => ({ width, height, data: Uint8Array.from(pixels.flat()) });
const colors = ({ data }: Raster) => new Set(Array.from({ length: data.length / 4 }, (_, i) => data.slice(i * 4, i * 4 + 4).join())).size;

/** A soft gradient with thousands of colours. */
function gradient(size = 64): Raster {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) data.set([x * 4, y * 4, (x + y) * 2, 255], (y * size + x) * 4);
  return { width: size, height: size, data };
}

describe('shrink', () => {
  it('averages what falls into a pixel and leaves clear pixels out of its colour', () => {
    const half = shrink(raster(2, 2, [200, 0, 0, 255], [0, 255, 0, 0], [100, 0, 0, 255], [0, 255, 0, 0]), 1, 1);
    expect([...half.data]).toEqual([150, 0, 0, 128]);
  });

  it('never enlarges', () => {
    const small = raster(1, 1, [1, 2, 3, 4]);
    expect(shrink(small, 8, 8)).toBe(small);
  });
});

describe('clearHidden', () => {
  it('blackens only what nobody can see', () => {
    expect([...clearHidden(raster(2, 1, [9, 8, 7, 0], [9, 8, 7, 1])).data]).toEqual([0, 0, 0, 0, 9, 8, 7, 1]);
  });
});

describe('reduceColors', () => {
  it('leaves a picture with few colours alone', () => {
    const picture = raster(2, 1, [1, 2, 3, 255], [4, 5, 6, 255]);
    expect(reduceColors(picture, 256).data).toEqual(picture.data);
  });

  it('gets thousands of colours down to a palette that looks the same', () => {
    const from = gradient();
    expect(colors(from)).toBeGreaterThan(3000);
    const to = reduceColors(from, 256);
    expect(colors(to)).toBeLessThanOrEqual(256);
    expect(difference(from, to)).toBeLessThan(4);
    expect(encodeIndexedPng(from)).toBeNull();
    expect(encodeIndexedPng(to)!.length).toBeGreaterThan(0);
  });
});
