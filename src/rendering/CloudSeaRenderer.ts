/**
 * The sea of clouds under an endless climb (render.config.json `cloudSea`), world space: once
 * the swamp's chunk is recycled, the world ends at the lowest kept chunk, and falling below it
 * ends the run. The trunk's cut foot has to dissolve there, so this is not a white block but
 * banks of haze, each thickening downward from nothing, in the trunk's own colours (`barkMix`):
 * the far one high and thin, the near one thick enough at the floor that nothing shows through.
 * Soft wisps drift along the top. The mist tide is a second one, in its own colour.
 *
 * cloudSeaSurface, seaBanks and seaCover are the pure part.
 */
import { Container, Graphics, Mesh, MeshGeometry } from 'pixi.js';
import type { RenderConfig } from '../config';
import { lerpColor, parseHex } from '../core/Color';
import { TAU, clamp, lerp } from '../core/MathUtils';
import type { ViewRect } from './AmbientParticles';
import { smooth } from './Shading';
import { softEllipse, softFill, softRamp, softShapes } from './SoftShapes';

export type CloudSeaStyle = RenderConfig['cloudSea'];
/** The bark at the floor, which the haze takes its colour from. */
export interface SeaPalette {
  trunkHighlight: number;
  trunkShade: number;
}

/** One bank of haze: clear `rise` px over the floor, at its full `alpha` `fade` px further down. */
export interface SeaBank {
  rise: number;
  fade: number;
  alpha: number;
  /** 0 the far, light bank; 1 the near, dark one. */
  near: number;
}

// Safety bounds against DevPanel typos, not tuning parameters.
const MIN_STEP = 4;
const MAX_POINTS = 2000;
const MAX_PUFFS = 200;
const MAX_BANKS = 6;
const MIN_FADE = 8;
/** Vertices down each column of a bank: its clear top, where it is thick, the bottom of the view. */
const ROWS = 3;

/** World y of the cloud crest at x: the floor rolling by waveHeight, drifting with time. */
export function cloudSeaSurface(x: number, floorY: number, time: number, s: CloudSeaStyle): number {
  if (!(s.waveLength > 0) || !(s.waveHeight > 0)) return floorY;
  const k = TAU / s.waveLength;
  const drift = time * s.waveSpeed;
  // Two waves (the second half as long, a third as high) so the crest never looks ruled.
  const wave = (Math.sin(k * (x - drift)) * 0.75 + Math.sin(2 * k * (x + drift * 0.6) + 1.3) * 0.25) * s.waveHeight;
  return floorY + clamp(wave, -s.waveHeight, s.waveHeight);
}

/** The banks, far one first. Each is thick by the floor even where its wave dips lowest. */
export function seaBanks(s: CloudSeaStyle): SeaBank[] {
  const count = clamp(Math.round(s.banks), 1, MAX_BANKS);
  const wave = Math.max(s.waveHeight, 0);
  return Array.from({ length: count }, (_, i) => {
    const near = count === 1 ? 1 : i / (count - 1);
    const fade = Math.max(lerp(s.rise, s.rise * 0.35, near), MIN_FADE);
    return { rise: fade + wave, fade, alpha: clamp(lerp(s.farAlpha, s.alpha, near), 0, 1), near };
  });
}

/** How much of what lies behind the banks is hidden at world y, 0 to 1. */
export function seaCover(x: number, y: number, floorY: number, time: number, s: CloudSeaStyle): number {
  let clear = 1;
  for (const [i, b] of seaBanks(s).entries()) clear *= 1 - b.alpha * smooth((y - bankTop(b, i, x, floorY, time, s)) / b.fade);
  return 1 - clear;
}

/** Each bank rolls on its own: moved along, and drifting at its own pace. */
function bankTop(b: SeaBank, i: number, x: number, floorY: number, time: number, s: CloudSeaStyle): number {
  return cloudSeaSurface(x + i * 271, floorY, time * (0.6 + 0.4 * b.near), s) - b.rise;
}

export class CloudSeaRenderer {
  readonly view = new Container({ label: 'cloud-sea' });
  private readonly banks = new Container<Mesh<MeshGeometry>>({ label: 'cloud-banks' });
  private readonly crest = new Graphics({ label: 'cloud-crest' });
  private columns = 0;

  constructor(private readonly style: CloudSeaStyle) {
    this.view.addChild(this.banks, this.crest);
  }

  /** `floorY` (world y of the floor) or null when there is no cloud floor (the swamp is there). */
  render(floorY: number | null, view: ViewRect, time: number, bark: SeaPalette | null = null): void {
    const s = this.style;
    const banks = seaBanks(s);
    const g = this.crest.clear();
    this.view.visible = floorY !== null && floorY - Math.max(s.waveHeight, 0) - banks[0]!.rise <= view.bottom;
    if (floorY === null || !this.view.visible) {
      for (const mesh of this.banks.removeChildren()) drop(mesh);
      return;
    }
    const step = Math.max(s.step, MIN_STEP, (view.right - view.left) / MAX_POINTS);
    const columns = Math.ceil((view.right - view.left) / step) + 3;
    if (columns !== this.columns || this.banks.children.length !== banks.length) {
      for (const mesh of this.banks.removeChildren()) drop(mesh);
      for (let i = 0; i < banks.length; i++) this.banks.addChild(new Mesh({ geometry: sheet(columns), texture: softRamp() }));
      this.columns = columns;
    }
    const bottom = Math.max(view.bottom, floorY) + Math.max(s.waveHeight, 0) + 1;
    const mix = bark ? clamp(s.barkMix, 0, 1) : 0;
    const light = lerpColor(parseHex(s.color), bark?.trunkHighlight ?? 0, mix);
    const deep = lerpColor(parseHex(s.deepColor), bark?.trunkShade ?? 0, mix);
    banks.forEach((b, i) => {
      const mesh = this.banks.children[i]!;
      const { positions } = mesh.geometry;
      for (let c = 0; c < columns; c++) {
        const x = view.left + (c - 1) * step;
        const top = bankTop(b, i, x, floorY, time, s);
        positions.set([x, top, x, top + b.fade, x, Math.max(bottom, top + b.fade)], c * ROWS * 2);
      }
      mesh.geometry.getBuffer('aPosition').update();
      mesh.tint = lerpColor(light, deep, b.near);
      mesh.alpha = b.alpha;
    });

    // Wisps along the top, wide and low, drifting with the waves.
    const spacing = Math.max(s.puffSpacing, (view.right - view.left) / MAX_PUFFS, MIN_STEP);
    const rx = Math.max(s.puffRadius, 0);
    const drift = time * s.waveSpeed * 0.5;
    const wisps = softShapes(1);
    if (rx > 0 && s.puffAlpha > 0) {
      for (let k = Math.floor((view.left - rx - drift) / spacing); k * spacing + drift <= view.right + rx; k++) {
        const x = k * spacing + drift;
        const size = 0.7 + 0.6 * Math.abs(Math.sin(k * 2.4)); // each its own size, whatever the time
        const y = cloudSeaSurface(x, floorY, time, s) - banks[0]!.rise * 0.35 * Math.abs(Math.sin(k * 1.7));
        softEllipse(g, wisps, x, y, rx * size, rx * size * 0.22);
      }
      g.fill(softFill(wisps.disc, lerpColor(parseHex(s.crestColor), bark?.trunkHighlight ?? 0, mix * 0.6), clamp(s.puffAlpha, 0, 1)));
    }
    if (s.crestWidth > 0 && s.crestAlpha > 0) {
      for (let c = 0; c < columns; c++) {
        const x = view.left + (c - 1) * step;
        const y = cloudSeaSurface(x, floorY, time, s);
        if (c === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke({ width: s.crestWidth, color: lerpColor(parseHex(s.crestColor), bark?.trunkHighlight ?? 0, mix), alpha: clamp(s.crestAlpha, 0, 1) });
    }
  }
}

/** A sheet `columns` wide whose texture runs from its top edge to its second row and stays there. */
function sheet(columns: number): MeshGeometry {
  const uvs = new Float32Array(columns * ROWS * 2);
  const indices: number[] = [];
  for (let c = 0; c < columns; c++) {
    uvs.set([0.5, 0, 0.5, 1, 0.5, 1], c * ROWS * 2);
    if (c === 0) continue;
    for (let r = 1; r < ROWS; r++) {
      const v = c * ROWS + r;
      indices.push(v - ROWS - 1, v - 1, v - ROWS, v - 1, v, v - ROWS);
    }
  }
  return new MeshGeometry({ positions: new Float32Array(columns * ROWS * 2), uvs, indices: new Uint32Array(indices) });
}

function drop(mesh: Mesh<MeshGeometry>): void {
  const { geometry } = mesh;
  mesh.destroy();
  geometry.destroy(true); // Pixi leaves a mesh's geometry to its maker
}
