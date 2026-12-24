/**
 * npm run slice -- <sheet.png> <layout.json> [clip ...]
 *
 * Cuts a sprite sheet into the frames the game asks for, straight into public/assets/. The layout
 * says where things are on the sheet (see SheetLayout); file names, frame sizes and pivots come
 * from assets.config.json, so the frames always fit what the game expects. Naming clips cuts only
 * their rows and leaves the pictures of the others as they are.
 */
// @ts-expect-error the project has no @types/node, and these calls are all of Node this uses
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
// @ts-expect-error see above
import { argv, exit } from 'node:process';
import { decodePng, encodePng } from './png.ts';
import { sliceSheet, type FramePlace, type SheetLayout } from './spriteSheet.ts';

const CONFIG = 'src/config/assets.config.json';
const OUT = 'public/assets';

interface CharacterJson {
  character: { clips: Record<string, { frames: string[]; pivotX: number; pivotY: number }> };
  specs: { character: Record<string, { width: number; height: number }> };
}

function main(sheetPath: string, layoutPath: string, only: string[]): void {
  const json = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as unknown;
  const config = json(CONFIG) as CharacterJson;
  const layout = json(layoutPath) as SheetLayout;
  const { clips } = config.character;
  const places: Record<string, FramePlace> = {};
  for (const { clip } of layout.rows) {
    const known = clips[clip];
    const spec = config.specs.character[clip];
    if (!known || !spec) throw new Error(`${CONFIG} has no clip "${clip}".`);
    if (known.frames.length !== layout.columns) throw new Error(`"${clip}" has ${known.frames.length} frames in ${CONFIG}, but the sheet has ${layout.columns} columns.`);
    places[clip] = { ...spec, pivotX: known.pivotX, pivotY: known.pivotY };
  }
  // Every frame is cut before the first is written, so a sheet that does not fit changes nothing.
  const frames = sliceSheet(decodePng(readFileSync(sheetPath)), layout, places, only.length > 0 ? only : undefined);
  for (const [clip, pictures] of Object.entries(frames)) {
    pictures.forEach((picture, k) => {
      const path = `${OUT}/${clips[clip]!.frames[k]}.png`;
      const file = encodePng(picture);
      mkdirSync(path.slice(0, path.lastIndexOf('/')), { recursive: true });
      writeFileSync(path, file);
      console.log(`${path}  ${picture.width}×${picture.height}  ${Math.round(file.length / 1024)} KB`);
    });
  }
}

const [sheet, layout, ...clips] = argv.slice(2) as [string?, string?, ...string[]];
if (!sheet || !layout) {
  console.error('Usage: npm run slice -- <sheet.png> <layout.json> [clip ...]');
  exit(1);
} else main(sheet, layout, clips);
