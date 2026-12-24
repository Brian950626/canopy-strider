/** The files under a folder, for the asset scripts. */
// @ts-expect-error the project has no @types/node, and these calls are all of Node this uses
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import type { AssetsConfig } from '../src/config';

export const ASSETS = 'public/assets';
const CONFIG = 'src/config/assets.config.json';
const PICTURE = /\.(webp|avif|png|jpe?g)$/i;

export function readAssetsConfig(): AssetsConfig {
  return JSON.parse(readFileSync(CONFIG, 'utf8')) as AssetsConfig;
}

/** Path under public/assets/ (with /) -> content. */
export function readPictures(): Record<string, Uint8Array> {
  if (!existsSync(ASSETS)) return {};
  const paths = readdirSync(ASSETS, { recursive: true }) as string[];
  const pictures = paths.filter((path) => PICTURE.test(path) && statSync(`${ASSETS}/${path}`).isFile()).sort();
  return Object.fromEntries(pictures.map((path) => [path.replaceAll('\\', '/'), readFileSync(`${ASSETS}/${path}`) as Uint8Array]));
}
