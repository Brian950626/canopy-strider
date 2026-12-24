/**
 * Round shading for shapes drawn with Graphics, which only fills in flat colours: narrow bands
 * across a trunk. Pure numbers; TreeRenderer turns them into polygons.
 */
import type { RenderConfig } from '../config';
import { clamp } from '../core/MathUtils';

/** A strip across a trunk, between `from` and `to` (-1 left edge, 1 right edge). */
export interface ShadeBand {
  from: number;
  to: number;
  /** How far toward the shade and the light colour the trunk goes there, 0 to 1. */
  shade: number;
  light: number;
}

/** A strip with one value, such as an opacity. */
export interface ValueBand {
  from: number;
  to: number;
  value: number;
}

/** Bands across a trunk: enough to look round, few enough to draw. Not tuning parameters. */
const MIN_BANDS = 8;
const MAX_BANDS = 160;

/**
 * A cylinder lit from one side. The bands are equally wide in angle, so they get narrower toward
 * the edges, where the surface turns away fastest and its brightness changes most.
 */
export function cylinderShading(style: RenderConfig['trunk']): ShadeBand[] {
  const count = clamp(Math.round(style.shadeSteps) || 0, MIN_BANDS, MAX_BANDS);
  const light = Math.asin(clamp(style.lightAt, -1, 1));
  const darkest = -Math.abs(Math.sin(light)); // at the edge farthest from the light
  const angle = (i: number) => (i / count - 0.5) * Math.PI;
  const edge = (i: number) => (i === 0 ? -1 : i === count ? 1 : Math.sin(angle(i)));
  return Array.from({ length: count }, (_, i) => {
    const lit = Math.cos(angle(i + 0.5) - light);
    return {
      from: edge(i),
      to: edge(i + 1),
      shade: clamp((style.shadeAlpha * (1 - lit)) / (1 - darkest), 0, 1),
      light: lit > 0 ? clamp(style.highlightAlpha * lit ** Math.max(style.highlightFocus, 1), 0, 1) : 0,
    };
  });
}

/** Round the bands' values (opacities) to multiples of `step`, at most 1, and join neighbours that end up the same: no more bands than can be told apart. */
export function mergeBands(bands: readonly ValueBand[], step: number): ValueBand[] {
  const out: ValueBand[] = [];
  for (const band of bands) {
    const value = step > 0 ? Math.min(Math.round(band.value / step) * step, 1) : band.value;
    const last = out[out.length - 1];
    if (last?.value === value) last.to = band.to;
    else out.push({ ...band, value });
  }
  return out;
}

/** 0 to 1 with a gentle start and end. */
export function smooth(t: number): number {
  const k = clamp(t, 0, 1);
  return k * k * (3 - 2 * k);
}
