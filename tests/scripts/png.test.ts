import { describe, expect, it } from 'vitest';
import { decodePng, encodePng } from '../../scripts/png';

/** Flat areas, gradients and noise, so that every row filter gets its turn. */
function picture(width: number, height: number) {
  const data = new Uint8Array(width * height * 4);
  let noise = 7;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      noise = (noise * 1103515245 + 12345) & 0x7fffffff;
      const v = y < height / 4 ? 90 : y < height / 2 ? x * 3 : y < (height * 3) / 4 ? y * 5 + x : noise >> 16;
      data.set([v & 255, (v + 40) & 255, (y * 7) & 255, x % 5 === 0 ? 0 : 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

describe('png', () => {
  it('comes back exactly as it was written', () => {
    const original = picture(37, 41);
    const read = decodePng(encodePng(original));
    expect([read.width, read.height]).toEqual([37, 41]);
    expect(read.data).toEqual(original.data);
  });

  it('packs flat colours well', () => {
    const flat = { width: 64, height: 64, data: new Uint8Array(64 * 64 * 4).fill(200) };
    expect(encodePng(flat).length).toBeLessThan(300);
  });

  it('says so when a file is no PNG, or a kind it cannot read', () => {
    expect(() => decodePng(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]))).toThrow(/PNG/);
    const grey = encodePng(picture(4, 4));
    grey[25] = 0; // IHDR colour type: greyscale
    expect(() => decodePng(grey)).toThrow(/RGBA/);
  });
});
