/**
 * Small textures made of noise, computed once when first asked for, so the wood grain and the
 * haze need no picture and no shader of their own (they work the same on WebGPU and WebGL2).
 * Both repeat without a seam. `grainAt` and `hazeAt` are the pure part.
 */
import { BufferImageSource, Texture } from 'pixi.js';
import { clamp, lerp } from '../core/MathUtils';
import { smooth } from './Shading';

/** Px of the grain: along the branch, across it. */
export const GRAIN_SIZE = { width: 256, height: 64 } as const;
/** Px of the haze: wide and low, as mist lies. */
export const HAZE_SIZE = { width: 256, height: 128 } as const;

/** Darkest and lightest the grain gets: it only darkens the wood under it. */
const GRAIN_DARK = 0.55;
const GRAIN_LIGHT = 1;

/** Deterministic hash of a grid point in [0, 1). */
function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000;
}

/** Value noise, 0 to 1, at `u`, `v` (0 to 1), with `cellsX` by `cellsY` cells; it repeats after 1. */
export function tileNoise(u: number, v: number, cellsX: number, cellsY: number, seed: number): number {
  const x = u * cellsX;
  const y = v * cellsY;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const at = (i: number, j: number) => hash(((i % cellsX) + cellsX) % cellsX, ((j % cellsY) + cellsY) % cellsY, seed);
  const tx = smooth(x - x0);
  const ty = smooth(y - y0);
  return lerp(lerp(at(x0, y0), at(x0 + 1, y0), tx), lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), tx), ty);
}

/** How bright the wood is at `u` (along the branch) and `v` (across), 0 to 1: long wavering fibres, fine pores between them. */
export function grainAt(u: number, v: number): number {
  const bent = v + (tileNoise(u, v, 4, 3, 11) - 0.5) * 0.16; // the fibres swerve, as round a knot
  const fibre = tileNoise(u, bent, 6, 14, 23);
  const fine = tileNoise(u, bent, 16, 32, 37);
  const line = 1 - Math.abs(fibre * 2 - 1); // thin dark lines where the noise crosses its middle
  const dark = clamp(line ** 3 * 0.75 + (1 - fine) * 0.35, 0, 1);
  return lerp(GRAIN_LIGHT, GRAIN_DARK, dark);
}

/** How thick the haze is at `u`, `v`, 0 to 1: long low banks, with clear air above and below them. */
export function hazeAt(u: number, v: number): number {
  const banks = tileNoise(u, v, 3, 4, 53) * 0.55 + tileNoise(u, v, 6, 9, 59) * 0.3 + tileNoise(u, v, 14, 18, 61) * 0.15;
  return smooth((banks - 0.24) / 0.5) * Math.sin(Math.PI * v) ** 1.5;
}

let grain: Texture | null = null;
let haze: Texture | null = null;

/** Light grey fibres running along x. Shared: do not destroy. */
export function woodGrain(): Texture {
  grain ??= bake(GRAIN_SIZE.width, GRAIN_SIZE.height, (u, v) => {
    const level = Math.round(grainAt(u, v) * 255);
    return [level, 255];
  });
  return grain;
}

/** White mist of varying thickness. Shared: do not destroy. */
export function hazeNoise(): Texture {
  haze ??= bake(HAZE_SIZE.width, HAZE_SIZE.height, (u, v) => {
    const level = Math.round(hazeAt(u, v) * 255);
    return [level, level]; // white times its opacity, which is how both renderers blend
  });
  return haze;
}

/** `pixel` gives [grey, opacity], 0 to 255, at the middle of each pixel. */
function bake(width: number, height: number, pixel: (u: number, v: number) => [number, number]): Texture {
  const resource = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [grey, alpha] = pixel((x + 0.5) / width, (y + 0.5) / height);
      resource.set([grey, grey, grey, alpha], (y * width + x) * 4);
    }
  }
  return new Texture({ source: new BufferImageSource({ resource, width, height, alphaMode: 'premultiplied-alpha', addressMode: 'repeat' }) });
}
