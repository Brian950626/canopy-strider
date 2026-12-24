/**
 * Cuts a sprite sheet into frames: one row per clip, one cell per frame. Pure, so it is tested
 * on tiny painted sheets; slice-sheet.ts reads and writes the files.
 *
 * Cutting along the grid is not enough for a painted (or generated) sheet:
 *   - A figure may reach over the grid line, so each connected figure goes whole to the cell its
 *     middle is in, and never leaves a sliver in the one next to it.
 *   - The background leaves faint pixels and specks behind; those are dropped.
 *   - No two cells hold the figure at quite the same place, which would make it shake. Frames are
 *     lined up with the first of their row by a part that should hold still (`steady`).
 */

/** RGBA, 8 bits each, not premultiplied. */
export interface Raster {
  width: number;
  height: number;
  data: Uint8Array;
}

/** x, y, width, height in px of the row's first cell. */
type Rect = readonly [x: number, y: number, width: number, height: number];

export interface ClipRow {
  clip: string;
  /** The point (px in the first cell) that lands on the frame's pivot: the soles, the hands. */
  origin: readonly [x: number, y: number];
  /** The part that holds still through the clip: frames are lined up by it. */
  steady: Rect;
  /** Left out of every frame: something the game draws itself. */
  erase?: Rect;
}

export interface SheetLayout {
  columns: number;
  /** Fainter pixels (0..255) are background. */
  minAlpha: number;
  /** Smaller loose bits (px) are dirt. */
  minArea: number;
  /** How far apart (px) two cells may hold the figure. */
  maxShift: number;
  /** Frames are this many times smaller than the sheet. */
  shrink: number;
  /** Top to bottom. */
  rows: readonly ClipRow[];
}

/** Size of a clip's frames in px, and where its pivot is (0..1 across and down). */
export interface FramePlace {
  width: number;
  height: number;
  pivotX: number;
  pivotY: number;
}

const NOBODY = -1;

/** Cuts the rows of `clips`, or all of them; the other rows need not fit anything. */
export function sliceSheet(sheet: Raster, layout: SheetLayout, places: Readonly<Record<string, FramePlace>>, clips?: readonly string[]): Record<string, Raster[]> {
  const { columns, rows } = layout;
  const unknown = clips?.find((clip) => !rows.some((row) => row.clip === clip));
  if (unknown !== undefined) throw new Error(`The layout has no clip "${unknown}", only ${rows.map((row) => row.clip).join(', ')}.`);
  const cellW = sheet.width / columns;
  const cellH = sheet.height / rows.length;
  if (!Number.isInteger(cellW) || !Number.isInteger(cellH)) {
    throw new Error(`A ${sheet.width}×${sheet.height} sheet does not divide into ${columns}×${rows.length} cells.`);
  }
  const owner = figures(sheet, layout, cellW, cellH);
  const frames: Record<string, Raster[]> = {};
  rows.forEach((row, r) => {
    if (clips && !clips.includes(row.clip)) return;
    const place = places[row.clip];
    if (!place) throw new Error(`No frame size for clip "${row.clip}".`);
    const cells = Array.from({ length: columns }, (_, c): Cell => ({ sheet, owner, id: r * columns + c, x: c * cellW, y: r * cellH }));
    frames[row.clip] = cells.map((cell, c) => {
      const shift = c === 0 ? { x: 0, y: 0 } : shiftBetween(cells[0]!, cell, row.steady, layout.maxShift);
      return shrink(compose(cell, shift, row, place, layout.shrink, `${row.clip} ${c + 1}`), layout.shrink);
    });
  });
  return frames;
}

/** One cell's figure, read in cell px; it may reach outside the cell. */
interface Cell {
  sheet: Raster;
  /** The cell each pixel of the sheet belongs to. */
  owner: Int16Array;
  id: number;
  /** Top left corner on the sheet. */
  x: number;
  y: number;
}

/** Gives every pixel to the cell its connected figure is centred in; background and dirt to nobody. */
function figures(sheet: Raster, layout: SheetLayout, cellW: number, cellH: number): Int16Array {
  const { width, height, data } = sheet;
  const owner = new Int16Array(width * height).fill(NOBODY);
  const seen = new Uint8Array(width * height);
  const solid = (i: number) => data[i * 4 + 3]! >= layout.minAlpha;
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || !solid(start)) continue;
    seen[start] = 1;
    const figure = [start];
    let left = width;
    let right = 0;
    let top = height;
    let bottom = 0;
    for (let k = 0; k < figure.length; k++) {
      const i = figure[k]!;
      const x = i % width;
      const y = (i - x) / width;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      for (let ny = Math.max(y - 1, 0); ny <= Math.min(y + 1, height - 1); ny++) {
        for (let nx = Math.max(x - 1, 0); nx <= Math.min(x + 1, width - 1); nx++) {
          const n = ny * width + nx;
          if (seen[n] || !solid(n)) continue;
          seen[n] = 1;
          figure.push(n);
        }
      }
    }
    if (figure.length < layout.minArea) continue;
    const id = Math.floor((top + bottom) / 2 / cellH) * layout.columns + Math.floor((left + right) / 2 / cellW);
    for (const i of figure) owner[i] = id;
  }
  return owner;
}

/** Index of a cell px in the sheet's pixels; -1 where the cell's figure is not. */
function at(cell: Cell, x: number, y: number): number {
  const sx = cell.x + x;
  const sy = cell.y + y;
  if (sx < 0 || sy < 0 || sx >= cell.sheet.width || sy >= cell.sheet.height) return -1;
  const i = sy * cell.sheet.width + sx;
  return cell.owner[i] === cell.id ? i : -1;
}

/** How much further right and down `cell` holds the steady part than `first` does. */
function shiftBetween(first: Cell, cell: Cell, [x0, y0, w, h]: Rect, reach: number): { x: number; y: number } {
  const { data } = cell.sheet;
  /** Premultiplied, so that what is not there has no colour to compare. */
  const channel = (i: number, c: number) => (i < 0 ? 0 : c === 3 ? data[i * 4 + 3]! : (data[i * 4 + c]! * data[i * 4 + 3]!) / 255);
  let best = { x: 0, y: 0 };
  let bestScore = Infinity;
  const shifts: { x: number; y: number }[] = [];
  for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) shifts.push({ x, y });
  shifts.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y)); // of two that fit as well, the smaller
  for (const shift of shifts) {
    let score = 0;
    for (let y = y0; y < y0 + h && score < bestScore; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const i = at(first, x, y);
        const j = at(cell, x + shift.x, y + shift.y);
        if (i < 0 && j < 0) continue;
        for (let c = 0; c < 4; c++) score += Math.abs(channel(i, c) - channel(j, c));
      }
    }
    if (score >= bestScore) continue;
    best = shift;
    bestScore = score;
  }
  return best;
}

/** The cell's figure on its frame, still at the sheet's size. */
function compose(cell: Cell, shift: { x: number; y: number }, row: ClipRow, place: FramePlace, scale: number, name: string): Raster {
  const width = place.width * scale;
  const height = place.height * scale;
  const frame: Raster = { width, height, data: new Uint8Array(width * height * 4) };
  const dx = Math.round(place.pivotX * width) - row.origin[0] - shift.x - cell.x;
  const dy = Math.round(place.pivotY * height) - row.origin[1] - shift.y - cell.y;
  const { sheet, owner, id } = cell;
  let empty = true;
  for (let i = 0; i < owner.length; i++) {
    if (owner[i] !== id) continue;
    const sx = i % sheet.width;
    const sy = (i - sx) / sheet.width;
    if (row.erase && inside(row.erase, sx - cell.x - shift.x, sy - cell.y - shift.y)) continue;
    empty = false;
    const x = sx + dx;
    const y = sy + dy;
    if (x < 0 || y < 0 || x >= width || y >= height) {
      throw new Error(`${name} does not fit a ${place.width}×${place.height} frame with its pivot at ${place.pivotX}, ${place.pivotY}.`);
    }
    frame.data.set(sheet.data.subarray(i * 4, i * 4 + 4), (y * width + x) * 4);
  }
  if (empty) throw new Error(`${name}: there is no figure in this cell.`);
  return frame;
}

function inside([x, y, w, h]: Rect, px: number, py: number): boolean {
  return px >= x && px < x + w && py >= y && py < y + h;
}

/** Averages blocks of `by`×`by` px, colours by their opacity: an edge gets fainter, not darker. */
function shrink(raster: Raster, by: number): Raster {
  if (by === 1) return raster;
  const width = raster.width / by;
  const height = raster.height / by;
  const small: Raster = { width, height, data: new Uint8Array(width * height * 4) };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0];
      let alpha = 0;
      for (let j = 0; j < by; j++) {
        for (let i = 0; i < by; i++) {
          const k = ((y * by + j) * raster.width + x * by + i) * 4;
          const a = raster.data[k + 3]!;
          alpha += a;
          for (let c = 0; c < 3; c++) sum[c]! += raster.data[k + c]! * a;
        }
      }
      const a = Math.round(alpha / (by * by));
      if (a > 0) small.data.set([...sum.map((s) => Math.round(s / alpha)), a], (y * width + x) * 4);
    }
  }
  return small;
}
