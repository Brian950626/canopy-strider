/**
 * Reads and writes PNG files with nothing but Node's zlib, so slicing a sheet needs no image
 * library. Only what the sheets are: 8-bit RGBA, not interlaced.
 */
// @ts-expect-error the project has no @types/node, and these calls are all of zlib it uses
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import type { Raster } from './spriteSheet.ts';

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const RGBA = 6;
const BPP = 4;
const FILTERS = 5;

export function decodePng(file: Uint8Array): Raster {
  if (!SIGNATURE.every((byte, i) => file[i] === byte)) throw new Error('Not a PNG file.');
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let width = 0;
  let height = 0;
  const packed: Uint8Array[] = [];
  for (let at = SIGNATURE.length; at < file.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...file.subarray(at + 4, at + 8));
    const body = at + 8;
    if (type === 'IHDR') {
      width = view.getUint32(body);
      height = view.getUint32(body + 4);
      if (file[body + 8] !== 8 || file[body + 9] !== RGBA || file[body + 12] !== 0) {
        throw new Error('Only 8-bit RGBA PNGs without interlacing can be read; save the sheet as one.');
      }
    } else if (type === 'IDAT') packed.push(file.subarray(body, body + length));
    at = body + length + 4; // and its checksum
  }
  const joined = new Uint8Array(packed.reduce((n, part) => n + part.length, 0));
  let end = 0;
  for (const part of packed) {
    joined.set(part, end);
    end += part.length;
  }
  const raw: Uint8Array = inflateSync(joined);
  const stride = width * BPP;
  const data = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    for (let x = 0; x < stride; x++) {
      data[y * stride + x] = raw[y * (stride + 1) + 1 + x]! + predict(filter, data, y, x, stride);
    }
  }
  return { width, height, data };
}

export function encodePng({ width, height, data }: Raster): Uint8Array {
  const stride = width * BPP;
  const raw = new Uint8Array((stride + 1) * height);
  const line = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    // The usual rule of thumb: the filter that leaves the smallest numbers packs best.
    let least = Infinity;
    for (let filter = 0; filter < FILTERS; filter++) {
      let sum = 0;
      for (let x = 0; x < stride; x++) {
        line[x] = data[y * stride + x]! - predict(filter, data, y, x, stride);
        sum += Math.min(line[x]!, 256 - line[x]!);
      }
      if (sum >= least) continue;
      least = sum;
      raw[y * (stride + 1)] = filter;
      raw.set(line, y * (stride + 1) + 1);
    }
  }
  const header = new Uint8Array(13);
  new DataView(header.buffer).setUint32(0, width);
  new DataView(header.buffer).setUint32(4, height);
  header.set([8, RGBA, 0, 0, 0], 8);
  const parts = [new Uint8Array(SIGNATURE), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', new Uint8Array(0))];
  const file = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let end = 0;
  for (const part of parts) {
    file.set(part, end);
    end += part.length;
  }
  return file;
}

/** What PNG filter 0..4 expects a byte to be, from the pixels to its left and above. */
function predict(filter: number, data: Uint8Array, y: number, x: number, stride: number): number {
  const at = y * stride + x;
  const left = x >= BPP ? data[at - BPP]! : 0;
  const up = y > 0 ? data[at - stride]! : 0;
  if (filter === 0) return 0;
  if (filter === 1) return left;
  if (filter === 2) return up;
  if (filter === 3) return (left + up) >> 1;
  const corner = x >= BPP && y > 0 ? data[at - stride - BPP]! : 0;
  const guess = left + up - corner;
  const toLeft = Math.abs(guess - left);
  const toUp = Math.abs(guess - up);
  const toCorner = Math.abs(guess - corner);
  return toLeft <= toUp && toLeft <= toCorner ? left : toUp <= toCorner ? up : corner;
}

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(body.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  out.set([...type].map((c) => c.charCodeAt(0)), 4);
  out.set(body, 8);
  view.setUint32(body.length + 8, crc32(out.subarray(4, body.length + 8)));
  return out;
}
