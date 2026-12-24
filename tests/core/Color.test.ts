import { describe, expect, it } from 'vitest';
import { darkenTo, lerpColor, parseHex } from '../../src/core/Color';

describe('Color', () => {
  it('parses #rrggbb into a 0xRRGGBB number', () => {
    expect(parseHex('#ff8000')).toBe(0xff8000);
    expect(parseHex('#0B1513')).toBe(0x0b1513);
  });

  it('interpolates each channel separately and rounds', () => {
    expect(lerpColor(0x000000, 0xffffff, 0.5)).toBe(0x808080);
    expect(lerpColor(0xff0000, 0x0000ff, 0.25)).toBe(0xbf0040);
  });

  it('clamps t to [0, 1]', () => {
    expect(lerpColor(0x102030, 0x405060, -1)).toBe(0x102030);
    expect(lerpColor(0x102030, 0x405060, 2)).toBe(0x405060);
  });

  it('finds the colour to multiply with, and never brightens', () => {
    expect(darkenTo(0xffffff, 0x336699)).toBe(0x336699);
    expect(darkenTo(0x804020, 0x402020)).toBe(0x8080ff);
    expect(darkenTo(0x202020, 0x404040)).toBe(0xffffff);
    expect(darkenTo(0x000000, 0x000000)).toBe(0xffffff);
  });
});
