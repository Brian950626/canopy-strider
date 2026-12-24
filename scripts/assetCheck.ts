/**
 * Checks the pictures in public/assets/ against assets.config.json before they are shipped: right
 * name, right size and shape, opacity where the slot needs it, edges that meet, not too heavy.
 * Missing pictures are fine (the game draws those parts), so they are only counted. Pure: the
 * command line around it is check-assets.ts.
 */
import { fileFor, manifestOf, type PictureSlot } from '../src/assets/AssetManifest.ts';
import type { AssetsConfig } from '../src/config';
import { decodePng } from './png.ts';
import { pictureInfo } from './pictureInfo.ts';
import type { Raster } from './spriteSheet.ts';

/** error: the game cannot use it as meant; warning: it works, but costs or looks more than it should. */
export type Level = 'error' | 'warning';

export interface Finding {
  level: Level;
  file: string;
  text: string;
}

export interface CheckReport {
  findings: Finding[];
  /** Slots with a file, slots without one, and all files together in bytes. */
  used: number;
  missing: number;
  bytes: number;
}

/** The mean difference (0 to 255) between two opposite edges above which a seam shows. */
const SEAM_LIMIT = 24;
/** How far a picture's shape may be from its slot's before it looks stretched. */
const SHAPE_LIMIT = 0.02;
const KB = 1024;

export function checkAssets(config: AssetsConfig, files: Readonly<Record<string, Uint8Array>>): CheckReport {
  const slots = manifestOf(config);
  const names = Object.fromEntries(Object.keys(files).map((file) => [file, '']));
  const findings: Finding[] = [];
  const known = new Set<string>();
  let used = 0;
  let bytes = 0;
  for (const slot of slots) {
    const file = fileFor(slot.path, names);
    if (!file) continue;
    used++;
    known.add(file);
    findings.push(...checkPicture(slot, file, files[file]!, budgetOf(config, slot)));
  }
  for (const [file, data] of Object.entries(files)) {
    bytes += data.length;
    if (!known.has(file)) findings.push({ level: 'warning', file, text: '沒有這個圖位，不會用到（檔名可能打錯，或同名的另一種格式優先）' });
  }
  if (bytes > config.budget.totalKB * KB) findings.push({ level: 'warning', file: '全部圖檔', text: `共 ${kb(bytes)}，超過 ${config.budget.totalKB} KB` });
  return { findings, used, missing: slots.length - used, bytes };
}

/** The most KB a slot's picture should weigh. */
export function budgetOf(config: AssetsConfig, { id }: PictureSlot): number {
  if (id.startsWith('aoi.')) return config.budget.characterKB;
  return id.split('.')[0]! in config.biomes ? config.budget.biomeKB : config.budget.speciesKB;
}

function checkPicture({ spec }: PictureSlot, file: string, data: Uint8Array, budgetKB: number): Finding[] {
  const out: Finding[] = [];
  const add = (level: Level, text: string) => out.push({ level, file, text });
  const info = pictureInfo(data);
  if (!info) {
    add('error', '不是能用的圖檔，或檔案不完整');
    return out;
  }
  const { width, height, alpha } = info;
  if (Math.abs(width / height / (spec.width / spec.height) - 1) > SHAPE_LIMIT) add('warning', `長寬比不合：${width}×${height}，建議 ${spec.width}×${spec.height}`);
  else if (width > spec.width) add('warning', `比需要的大：${width}×${height}，建議 ${spec.width}×${spec.height}`);
  if (spec.transparent && alpha === false) add('error', '這個圖位要透明背景，但圖檔沒有透明度');
  if (data.length > budgetKB * KB) add('warning', `${kb(data.length)}，超過 ${budgetKB} KB`);
  if (info.type === 'png' && spec.seamless !== 'none') {
    const picture = tryDecode(data);
    if (picture) {
      const { x, y } = seams(picture);
      if (x > SEAM_LIMIT) add('warning', `左右接不上（平均差 ${Math.round(x)}）`);
      if (spec.seamless === 'xy' && y > SEAM_LIMIT) add('warning', `上下接不上（平均差 ${Math.round(y)}）`);
    }
  }
  return out;
}

/** Null for a kind of PNG png.ts does not read. */
function tryDecode(data: Uint8Array): Raster | null {
  try {
    return decodePng(data);
  } catch {
    return null;
  }
}

/** Mean difference between the left and right edge, and between the top and bottom one. */
export function seams({ width, height, data }: Raster): { x: number; y: number } {
  const at = (px: number, py: number) => (py * width + px) * 4;
  const gap = (a: number, b: number) => [0, 1, 2, 3].reduce((sum, c) => sum + Math.abs(data[a + c]! - data[b + c]!), 0) / 4;
  let [x, y] = [0, 0];
  for (let j = 0; j < height; j++) x += gap(at(0, j), at(width - 1, j)) / height;
  for (let i = 0; i < width; i++) y += gap(at(i, 0), at(i, height - 1)) / width;
  return { x, y };
}

export function kb(bytes: number): string {
  return `${Math.round(bytes / KB)} KB`;
}
