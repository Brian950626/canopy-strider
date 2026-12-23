/**
 * The pictures in words, for the DevPanel: which are in use, which files to add and what they
 * should be like, and what is wrong with the ones that are there. In short lines: it is narrow.
 */
import type { PictureSpec } from '../config';
import type { AssetLoader, AssetState } from './AssetLoader';

const EDGES: Record<string, string> = { x: '左右無縫', xy: '四邊無縫', none: '不必無縫' };
const MARKS: Record<AssetState, string> = { ready: '✓', loading: '…', missing: '–', broken: '✗' };

export function specText(spec: PictureSpec): string {
  return `${spec.width}×${spec.height} · ${EDGES[spec.seamless] ?? spec.seamless} · ${spec.transparent ? '透明背景' : '不透明'}`;
}

/** How many pictures are in use and missing; then, if any are, on their way, broken or misnamed. */
export function pictureSummary(assets: AssetLoader): string {
  const count = (state: AssetState) => assets.slots.filter((slot) => assets.state(slot.id) === state).length;
  const counts: [string, number][] = [['載入中', count('loading')], ['壞檔', count('broken')], ['檔名不符', assets.unused.length]];
  const rest = counts.filter(([, n]) => n > 0).map(([name, n]) => `${name} ${n}`);
  return `使用中 ${count('ready')}／${assets.slots.length} · 缺圖 ${count('missing')}${rest.length > 0 ? `\n${rest.join(' · ')}` : ''}`;
}

/** Every picture the game can use, then the files it does not know. */
export function pictureList(assets: AssetLoader): string {
  const lines = ['放進 public/assets/：'];
  for (const { id, path, spec } of assets.slots) {
    const state = assets.state(id);
    const size = assets.size(id);
    lines.push(`${MARKS[state]} ${assets.file(id) ?? path}`, `   ${specText(spec)}`);
    if (state === 'broken') lines.push('   壞檔，改用程式畫');
    else if (size && (size.width !== spec.width || size.height !== spec.height)) lines.push(`   實際 ${size.width}×${size.height}`);
  }
  for (const file of assets.unused) lines.push(`? ${file}`, '   沒有這個圖位，檔名可能打錯');
  return lines.join('\n');
}
