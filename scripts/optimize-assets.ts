/**
 * npm run assets:optimize [-- --write] [--colors 256] [part of a path ...]
 *
 * Makes the PNGs in public/assets/ smaller (optimizePicture.ts) and says by how much. Nothing is
 * changed without --write; then each original is first kept under assets-original/, unless one is
 * there already. WebP and the others are left alone: Node has no encoder for them.
 */
// @ts-expect-error the project has no @types/node, and these calls are all of Node this uses
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
// @ts-expect-error see above
import { argv } from 'node:process';
import { fileFor, manifestOf } from '../src/assets/AssetManifest.ts';
import { kb } from './assetCheck.ts';
import { ASSETS, readAssetsConfig, readPictures } from './files.ts';
import { clearHidden, difference, reduceColors, shrink } from './optimizePicture.ts';
import { decodePng, encodeIndexedPng, encodePng } from './png.ts';

const KEEP = 'assets-original';
const MAX_COLORS = 256;

const args = argv.slice(2) as string[];
const write = args.includes('--write');
const colorsAt = args.indexOf('--colors');
const colors = colorsAt >= 0 ? Math.min(Math.max(Math.round(Number(args[colorsAt + 1])) || MAX_COLORS, 2), MAX_COLORS) : 0;
const only = args.filter((arg, i) => !arg.startsWith('--') && (colorsAt < 0 || i !== colorsAt + 1));

const pictures = readPictures();
const names = Object.fromEntries(Object.keys(pictures).map((file) => [file, '']));
const save = (path: string, data: Uint8Array) => {
  mkdirSync(path.slice(0, path.lastIndexOf('/')), { recursive: true });
  writeFileSync(path, data);
};

let [before, after] = [0, 0];
for (const { path, spec } of manifestOf(readAssetsConfig())) {
  const file = fileFor(path, names);
  if (!file?.endsWith('.png') || (only.length > 0 && !only.some((part) => file.includes(part)))) continue;
  const original = pictures[file]!;
  let picture;
  try {
    picture = decodePng(original);
  } catch (error) {
    console.log(`略過 ${file}：${(error as Error).message}`);
    continue;
  }
  const sized = clearHidden(shrink(picture, spec.width, spec.height));
  const reduced = colors > 0 ? reduceColors(sized, colors) : sized;
  const packed = (colors > 0 ? encodeIndexedPng(reduced) : null) ?? encodePng(reduced);
  const smaller = packed.length < original.length;
  before += original.length;
  after += smaller ? packed.length : original.length;
  const loss = colors > 0 ? `，平均色差 ${difference(sized, reduced).toFixed(2)}／255` : '';
  console.log(`${file}  ${kb(original.length)} → ${smaller ? kb(packed.length) : '不變'}${smaller ? loss : ''}`);
  if (!smaller || !write) continue;
  if (!existsSync(`${KEEP}/${file}`)) save(`${KEEP}/${file}`, original);
  save(`${ASSETS}/${file}`, packed);
}
console.log(`PNG 共 ${kb(before)} → ${kb(after)}${write ? `，原圖留在 ${KEEP}/` : '。這是試算，加上 --write 才會寫入。'}`);
