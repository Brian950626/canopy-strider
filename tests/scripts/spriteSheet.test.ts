import { describe, expect, it } from 'vitest';
import { sliceSheet, type ClipRow, type Raster, type SheetLayout } from '../../scripts/spriteSheet';

type Rgba = readonly [number, number, number, number];
const RED: Rgba = [200, 40, 40, 255];
const BLUE: Rgba = [40, 40, 200, 255];
const NONE: Rgba = [0, 0, 0, 0];
/** What the picture generator leaves under its transparent background. */
const GREY: Rgba = [132, 129, 124, 0];

/** Two cells across, 20×20 px each. */
const CELL = 20;

function sheet(rows = 1): Raster {
  const raster = { width: CELL * 2, height: CELL * rows, data: new Uint8Array(CELL * 2 * CELL * rows * 4) };
  paint(raster, 0, 0, raster.width, raster.height, GREY);
  return raster;
}

function paint(raster: Raster, x: number, y: number, w: number, h: number, colour: Rgba): void {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) raster.data.set(colour, (j * raster.width + i) * 4);
}

function pixel(raster: Raster, x: number, y: number): number[] {
  return [...raster.data.subarray((y * raster.width + x) * 4, (y * raster.width + x) * 4 + 4)];
}

function painted(raster: Raster): number {
  let n = 0;
  for (let i = 3; i < raster.data.length; i += 4) if (raster.data[i]! > 0) n++;
  return n;
}

const row = (clip: string, more: Partial<ClipRow> = {}): ClipRow => ({ clip, origin: [10, 18], steady: [6, 4, 8, 14], ...more });
const layout = (rows: ClipRow[], more: Partial<SheetLayout> = {}): SheetLayout => ({ columns: 2, minAlpha: 16, minArea: 4, maxShift: 5, shrink: 1, rows, ...more });
/** Frames of 24×24 whose pivot is at (12, 20). */
const PLACE = { width: 24, height: 24, pivotX: 0.5, pivotY: 20 / 24 };

describe('sliceSheet', () => {
  it('cuts one frame per cell, with the origin of the cell on the pivot of the frame', () => {
    const s = sheet();
    paint(s, 8, 4, 4, 14, RED);
    paint(s, CELL + 8, 4, 4, 14, RED);
    const { idle } = sliceSheet(s, layout([row('idle')]), { idle: PLACE });
    expect(idle!.length).toBe(2);
    for (const frame of idle!) {
      expect([frame.width, frame.height]).toEqual([24, 24]);
      expect(painted(frame)).toBe(4 * 14);
      expect(pixel(frame, 10, 6)).toEqual([...RED]); // cell (8, 4) - origin (10, 18) + pivot (12, 20)
      expect(pixel(frame, 13, 19)).toEqual([...RED]);
    }
  });

  it('keeps a figure whole that reaches over the grid line, and out of the cell next to it', () => {
    const s = sheet(2);
    for (const x of [8, CELL + 8]) {
      paint(s, x, 4, 4, 13, RED);
      paint(s, x, CELL - 2, 4, 16, BLUE); // 2 px up into the row above
    }
    const { run, swing } = sliceSheet(s, layout([row('run'), row('swing', { steady: [6, 0, 8, 14] })]), { run: PLACE, swing: PLACE });
    expect(painted(run![0]!)).toBe(4 * 13);
    expect(painted(swing![0]!)).toBe(4 * 16);
    expect(pixel(swing![0]!, 10, 0)).toEqual([...BLUE]);
  });

  it('drops faint leftovers of the background and loose specks, and leaves no colour behind', () => {
    const s = sheet();
    for (const x of [8, CELL + 8]) {
      paint(s, x, 4, 4, 14, RED);
      paint(s, x + 4, 4, 1, 14, [132, 129, 124, 15]); // a faint rim along the figure
    }
    paint(s, 2, 2, 1, 3, BLUE); // 3 px: under minArea
    const { idle } = sliceSheet(s, layout([row('idle')]), { idle: PLACE });
    expect(painted(idle![0]!)).toBe(4 * 14);
    expect(pixel(idle![0]!, 14, 10)).toEqual([...NONE]);
    expect(pixel(idle![0]!, 0, 0)).toEqual([...NONE]);
  });

  it('lines frames up by the part that holds still, so only what moves moves', () => {
    const s = sheet();
    paint(s, 8, 4, 4, 14, RED);
    paint(s, 12, 8, 3, 2, BLUE); // an arm
    paint(s, CELL + 8 + 3, 4 - 2, 4, 14, RED); // the same figure, 3 px right and 2 px up
    paint(s, CELL + 12 + 3, 13 - 2, 3, 2, BLUE); // its arm hangs lower
    const { idle } = sliceSheet(s, layout([row('idle', { steady: [6, 2, 6, 18] })]), { idle: PLACE });
    const [a, b] = idle!;
    for (const y of [6, 19]) expect(pixel(b!, 10, y)).toEqual(pixel(a!, 10, y));
    expect(pixel(a!, 14, 10)).toEqual([...BLUE]);
    expect(pixel(b!, 14, 10)).toEqual([...NONE]);
    expect(pixel(b!, 14, 15)).toEqual([...BLUE]);
  });

  it('erases what the game draws itself (the rope above the hands)', () => {
    const s = sheet();
    for (const x of [8, CELL + 8]) {
      paint(s, x, 8, 4, 10, RED);
      paint(s, x + 3, 0, 1, 8, BLUE); // the rope
    }
    const { swing } = sliceSheet(s, layout([row('swing', { erase: [10, 0, 4, 8] })]), { swing: PLACE });
    for (const frame of swing!) expect(painted(frame)).toBe(4 * 10);
  });

  it('shrinks without darkening the edges', () => {
    const s = sheet();
    for (const x of [7, CELL + 7]) paint(s, x, 4, 5, 14, RED); // 7 is odd: the left edge covers half a pixel
    const { idle } = sliceSheet(s, layout([row('idle')], { shrink: 2 }), { idle: { width: 12, height: 12, pivotX: 0.5, pivotY: 10 / 12 } });
    expect([idle![0]!.width, idle![0]!.height]).toEqual([12, 12]);
    expect(pixel(idle![0]!, 4, 5)).toEqual([200, 40, 40, 128]);
    expect(pixel(idle![0]!, 5, 5)).toEqual([...RED]);
  });

  it('refuses to cut a figure off, or to cut a sheet that does not divide', () => {
    const s = sheet();
    paint(s, 1, 4, 18, 14, RED);
    paint(s, CELL + 1, 4, 18, 14, RED);
    expect(() => sliceSheet(s, layout([row('glide')]), { glide: { width: 12, height: 24, pivotX: 0.5, pivotY: 20 / 24 } })).toThrow(/glide 1 .*12×24/);
    expect(() => sliceSheet(s, layout([row('glide')], { columns: 3 }), { glide: PLACE })).toThrow(/3/);
  });

  it('cuts only the clips asked for, whatever the other rows hold', () => {
    const s = sheet(2);
    for (const x of [8, CELL + 8]) paint(s, x, 4, 4, 14, RED);
    paint(s, 0, CELL + 1, CELL - 1, 18, BLUE); // too wide for its frame, and no second one
    const rows = layout([row('run'), row('swing')]);
    const places = { run: PLACE, swing: { ...PLACE, width: 12 } };
    expect(() => sliceSheet(s, rows, places)).toThrow(/swing 1/);
    const frames = sliceSheet(s, rows, places, ['run']);
    expect(Object.keys(frames)).toEqual(['run']);
    expect(frames.run!.map(painted)).toEqual([4 * 14, 4 * 14]);
    expect(() => sliceSheet(s, rows, places, ['runn'])).toThrow(/"runn".*run, swing/);
  });

  it('says which cell is empty', () => {
    const s = sheet();
    paint(s, 8, 4, 4, 14, RED);
    expect(() => sliceSheet(s, layout([row('idle')]), { idle: PLACE })).toThrow(/idle 2/);
  });
});
