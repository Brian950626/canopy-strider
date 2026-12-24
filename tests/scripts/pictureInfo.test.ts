import { describe, expect, it } from 'vitest';
import { pictureInfo } from '../../scripts/pictureInfo';
import { encodeIndexedPng, encodePng } from '../../scripts/png';

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));
/** A WebP with one chunk, whose content starts with `body`. */
const webp = (kind: string, body: number[]) => Uint8Array.from([...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP'), ...ascii(kind), 0, 0, 0, 0, ...body, ...Array<number>(16).fill(0)]);

describe('pictureInfo', () => {
  it('reads PNGs, with and without a palette', () => {
    const picture = { width: 3, height: 2, data: new Uint8Array(24).fill(200) };
    expect(pictureInfo(encodePng(picture))).toEqual({ type: 'png', width: 3, height: 2, alpha: true });
    expect(pictureInfo(encodeIndexedPng(picture)!)).toEqual({ type: 'png', width: 3, height: 2, alpha: true });
    picture.data.fill(255);
    expect(pictureInfo(encodeIndexedPng(picture)!)?.alpha).toBe(false); // nothing see-through in its palette
  });

  it('reads the three kinds of WebP', () => {
    expect(pictureInfo(webp('VP8X', [0x10, 0, 0, 0, 0xff, 0x07, 0, 0xff, 0x05, 0]))).toEqual({ type: 'webp', width: 2048, height: 1536, alpha: true });
    const bits = 511 | (255 << 14) | (1 << 28);
    expect(pictureInfo(webp('VP8L', [0x2f, bits & 0xff, (bits >> 8) & 0xff, (bits >> 16) & 0xff, (bits >> 24) & 0xff]))).toEqual({ type: 'webp', width: 512, height: 256, alpha: true });
    expect(pictureInfo(webp('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, 0x00, 0x04, 0x00, 0x02]))).toEqual({ type: 'webp', width: 1024, height: 512, alpha: false });
  });

  it('reads a JPEG past the parts before its size, and an AVIF', () => {
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc4, 0, 3, 0, 0xff, 0xc2, 0, 11, 8, 0x01, 0x00, 0x02, 0x00, 3]);
    expect(pictureInfo(jpeg)).toEqual({ type: 'jpeg', width: 512, height: 256, alpha: false });
    const avif = Uint8Array.from([0, 0, 0, 24, ...ascii('ftypavif'), 0, 0, 0, 0, ...ascii('mif1'), 0, 0, 0, 20, ...ascii('ispe'), 0, 0, 0, 0, 0, 0, 4, 0, 0, 0, 2, 0]);
    expect(pictureInfo(avif)).toEqual({ type: 'avif', width: 1024, height: 512, alpha: null });
  });

  it('knows a file that is no picture, or was cut off', () => {
    expect(pictureInfo(Uint8Array.from(ascii('<!DOCTYPE html>')))).toBeNull();
    expect(pictureInfo(new Uint8Array(0))).toBeNull();
    expect(pictureInfo(encodePng({ width: 3, height: 2, data: new Uint8Array(24) }).slice(0, 18))).toBeNull();
  });
});
