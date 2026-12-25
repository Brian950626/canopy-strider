/**
 * Soft-edged ellipses and bars for Graphics, which only draws hard ones: a small texture, made
 * here, stretched over the shape. A soft edge then costs one shape, not a stack of see-through
 * copies that the graphics card would have to paint one after the other.
 */
import { BufferImageSource, Matrix, Texture, type Graphics, type GraphicsContext } from 'pixi.js';
import { clamp } from '../core/MathUtils';
import { smooth } from './Shading';

export interface SoftShapes {
  /** Solid in the middle, clear at the rim. White: the fill gives it its colour. */
  readonly disc: Texture;
  /** The same, but only from side to side. */
  readonly bar: Texture;
  /** How much bigger to draw them, so that they are half faded where the shape's real edge is. */
  readonly grow: number;
}

/** Px across; the graphics card smooths between them. */
const SIZE = 128;
/** Softness is rounded to steps of one in this many, so that a slider cannot make a texture for every value. */
const STEPS = 50;
const cache = new Map<number, SoftShapes>();

/** `softness`: how much of the way from the middle to the rim fades, 0 (nearly hard) to 1. Shared: do not destroy. */
export function softShapes(softness: number): SoftShapes {
  const key = clamp(Math.round(softness * STEPS) || 1, 1, STEPS);
  let made = cache.get(key);
  if (!made) {
    const share = key / STEPS;
    const cover = (r: number) => smooth((1 - r) / share);
    const from = (i: number) => (i + 0.5) / (SIZE / 2) - 1; // -1 to 1 across the texture
    made = {
      disc: texture(SIZE, (x, y) => cover(Math.hypot(from(x), from(y)))),
      bar: texture(1, (x) => cover(Math.abs(from(x)))),
      grow: 1 / (1 - share / 2),
    };
    cache.set(key, made);
  }
  return made;
}

/** Turns a texture round from left to right, inside the shape it fills. */
export const MIRROR = new Matrix(-1, 0, 0, 1, 1, 0);

let ramp: Texture | null = null;
const beams = new Map<number, Texture>();

/** Clear at its top, solid at its bottom, for things that thicken downward. White; shared: do not destroy. */
export function softRamp(): Texture {
  ramp ??= texture(SIZE, (_, y) => smooth(y / (SIZE - 1)));
  return ramp;
}

/**
 * A beam of light: brightest at its bottom, thinning out to its top, clear at both sides. Its
 * bottom end is soft too, over `foot` (0 to 1) of its length. White; shared: do not destroy.
 */
export function softBeam(foot: number): Texture {
  const key = clamp(Math.round(foot * STEPS) || 1, 1, STEPS);
  let made = beams.get(key);
  if (!made) {
    const along = (y: number) => {
      const up = 1 - (y + 0.5) / SIZE;
      return smooth(up / (key / STEPS)) * (1 - up) ** 1.4;
    };
    beams.set(key, (made = texture(SIZE, (x, y) => smooth(1 - Math.abs((x + 0.5) / (SIZE / 2) - 1)) * along(y))));
  }
  return made;
}

/** Add a soft ellipse to the path; fill it with `softFill`. */
export function softEllipse(g: Graphics | GraphicsContext, { grow }: SoftShapes, x: number, y: number, rx: number, ry: number): void {
  g.rect(x - rx * grow, y - ry * grow, rx * grow * 2, ry * grow * 2);
}

/** The fill for soft shapes: the texture is stretched over each shape of the path. */
export function softFill(texture: Texture, color: number, alpha: number) {
  return { texture, textureSpace: 'local', color, alpha } as const;
}

function texture(height: number, cover: (x: number, y: number) => number): Texture {
  const resource = new Uint8Array(SIZE * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < SIZE; x++) resource.fill(Math.round(cover(x, y) * 255), (y * SIZE + x) * 4, (y * SIZE + x + 1) * 4);
  }
  // White times its opacity in every channel already, which is how both renderers blend.
  return new Texture({ source: new BufferImageSource({ resource, width: SIZE, height, alphaMode: 'premultiplied-alpha' }) });
}
