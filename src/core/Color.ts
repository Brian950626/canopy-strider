/**
 * Colour helpers for config colours ('#rrggbb') and Pixi colours (0xRRGGBB numbers).
 */
import { clamp } from './MathUtils';

/** '#rrggbb' -> 0xRRGGBB (0 for anything unparsable). */
export function parseHex(hex: string): number {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  return Number.isFinite(value) ? value : 0;
}

/** Per-channel linear interpolation between two 0xRRGGBB colours, t clamped to [0, 1]. */
export function lerpColor(a: number, b: number, t: number): number {
  const k = clamp(t, 0, 1);
  const channel = (shift: number) => {
    const ca = (a >> shift) & 0xff;
    const cb = (b >> shift) & 0xff;
    return Math.round(ca + (cb - ca) * k) << shift;
  };
  return channel(16) | channel(8) | channel(0);
}

/** The colour that turns `from` into `to` when multiplied with it, as far as darkening can (at most white). */
export function darkenTo(from: number, to: number): number {
  const channel = (shift: number) => {
    const target = (to >> shift) & 0xff;
    const start = (from >> shift) & 0xff;
    return (target >= start ? 0xff : Math.round((target / start) * 0xff)) << shift;
  };
  return channel(16) | channel(8) | channel(0);
}
