/**
 * Air between the background and the tree (render.config.json `haze`), screen space: a few
 * sheets of thin mist, one behind the other, each with its own noise (NoiseTextures), scroll
 * speed and drift, thicker when the weather is misty. Faint and in the biome's own fog colour,
 * so the depth comes from many small steps and not from big blurred shapes, and the
 * branches in front keep their contrast. `hazeSheets` is the pure part.
 */
import { Container, TilingSprite } from 'pixi.js';
import type { RenderConfig } from '../config';
import { lerpColor } from '../core/Color';
import { clamp, lerp } from '../core/MathUtils';
import type { BiomeSample } from '../world/BiomeManager';
import { HAZE_SIZE, hazeNoise } from './NoiseTextures';

export type HazeStyle = RenderConfig['haze'];

export interface HazeSheet {
  /** Px on the screen for the texture's width and height. */
  tileWidth: number;
  tileHeight: number;
  /** How far it follows the camera (0 far, like the sky; 1 like the tree). */
  factor: number;
  drift: number;
  alpha: number;
}

const MAX_SHEETS = 6;
const MIN_TILE = 64;

/** The sheets, far one first: nearer ones are bigger and move faster. */
export function hazeSheets(s: HazeStyle): HazeSheet[] {
  const count = clamp(Math.round(s.sheets), 0, MAX_SHEETS);
  return Array.from({ length: count }, (_, i) => {
    const near = count === 1 ? 1 : i / (count - 1);
    return {
      tileWidth: Math.max(lerp(s.tileFar, s.tileNear, near), MIN_TILE),
      tileHeight: Math.max(lerp(s.tileFar, s.tileNear, near) * s.flatness, MIN_TILE / 4),
      factor: lerp(s.factorFar, s.factorNear, near),
      drift: s.drift * lerp(0.5, 1, near) * (i % 2 === 0 ? 1 : -0.7),
      alpha: s.alpha,
    };
  });
}

/** The most the sheets can cover together, 0 to 1. */
export function hazeCover(s: HazeStyle): number {
  return 1 - hazeSheets(s).reduce((clear, sheet) => clear * (1 - clamp(sheet.alpha, 0, 1)), 1);
}

export class HazeRenderer {
  readonly view = new Container<TilingSprite>({ label: 'haze' });

  constructor(private readonly style: HazeStyle) {}

  /** `mist`: how misty the weather is, 0 to 1. */
  render(screenW: number, screenH: number, camX: number, camAltitude: number, sample: BiomeSample, time: number, mist = 0): void {
    const s = this.style;
    const sheets = hazeSheets(s);
    while (this.view.children.length < sheets.length) this.view.addChild(new TilingSprite({ texture: hazeNoise() }));
    // Mist in the biome's fog colour, held back toward its background so that it never glows.
    const color = lerpColor(sample.palette.background, sample.palette.fog, clamp(s.fogMix, 0, 1));
    const thick = clamp(s.density + sample.atmosphere.fogDensity * s.fogGain + clamp(mist, 0, 1) * s.mistGain, 0, 1);
    this.view.children.forEach((sprite, i) => {
      const sheet = sheets[i];
      sprite.visible = sheet !== undefined;
      if (!sheet) return;
      sprite.setSize(screenW, screenH);
      sprite.tileScale.set(sheet.tileWidth / HAZE_SIZE.width, sheet.tileHeight / HAZE_SIZE.height);
      sprite.tilePosition.set(-camX * sheet.factor + time * sheet.drift + i * 311, camAltitude * sheet.factor + i * 173);
      sprite.tint = color;
      sprite.alpha = clamp(sheet.alpha, 0, 1) * thick;
    });
  }
}
