/**
 * npm run assets:check [-- --strict]
 *
 * Reports what is wrong with the pictures in public/assets/ (assetCheck.ts). It runs before every
 * build and never stops one: a picture that cannot be used is drawn by the game instead. With
 * --strict an error ends it with exit code 1, for a build server.
 */
// @ts-expect-error the project has no @types/node, and these calls are all of Node this uses
import { argv, exit } from 'node:process';
import { checkAssets, kb } from './assetCheck.ts';
import { readAssetsConfig, readPictures } from './files.ts';

const { findings, used, missing, bytes } = checkAssets(readAssetsConfig(), readPictures());
console.log(`圖檔檢查：使用中 ${used}，缺圖 ${missing}（由程式畫），共 ${kb(bytes)}`);
for (const { level, file, text } of findings) console.log(`${level === 'error' ? '✗ 錯誤' : '! 提醒'}  ${file}  ${text}`);
const errors = findings.filter((f) => f.level === 'error').length;
console.log(errors + findings.length === 0 ? '全部符合。' : `${errors} 個錯誤，${findings.length - errors} 個提醒。`);
if (errors > 0 && (argv as string[]).includes('--strict')) exit(1);
