import { describe, expect, it } from 'vitest';
import { contrastRatio, multiplyColor } from './contrast';

describe('contrast helper', () => {
  it('multiplies like a Pixi tint', () => {
    expect(multiplyColor(0xffffff, 0x336699)).toBe(0x336699);
    expect(multiplyColor(0x808080, 0xff8000)).toBe(0x804000);
  });

  it('gives the WCAG contrast ratio, whichever colour comes first', () => {
    expect(contrastRatio(0x000000, 0xffffff)).toBeCloseTo(21, 5);
    expect(contrastRatio(0x777777, 0xffffff)).toBeCloseTo(4.48, 2);
    expect(contrastRatio(0xffffff, 0x777777)).toBeCloseTo(4.48, 2);
    expect(contrastRatio(0x123456, 0x123456)).toBe(1);
  });
});
