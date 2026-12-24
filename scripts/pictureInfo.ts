/**
 * What kind of picture a file is, from its first bytes: no image library needed. PNG, WebP,
 * JPEG and AVIF, the types the game loads.
 */
export interface PictureInfo {
  type: 'png' | 'webp' | 'jpeg' | 'avif';
  width: number;
  height: number;
  /** Whether it can have see-through parts; null: the header does not say. */
  alpha: boolean | null;
}

const text = (file: Uint8Array, at: number, length: number) => String.fromCharCode(...file.subarray(at, at + length));

/** Null: not a picture the game could load, or cut off before its size. */
export function pictureInfo(file: Uint8Array): PictureInfo | null {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  try {
    if (file[0] === 0x89 && text(file, 1, 3) === 'PNG') return png(file, view);
    if (text(file, 0, 4) === 'RIFF' && text(file, 8, 4) === 'WEBP') return webp(file, view);
    if (file[0] === 0xff && file[1] === 0xd8) return jpeg(file, view);
    if (text(file, 4, 4) === 'ftyp' && /avif|avis/.test(text(file, 8, 24))) return avif(file, view);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error; // cut off: reading went past the end
  }
  return null;
}

function png(file: Uint8Array, view: DataView): PictureInfo {
  const color = view.getUint8(25);
  let alpha = color === 4 || color === 6;
  // Pictures with a palette keep their opacities in a chunk of their own, before the pixels.
  for (let at = 8; !alpha && at + 8 <= file.length; at += view.getUint32(at) + 12) {
    const type = text(file, at + 4, 4);
    if (type === 'IDAT') break;
    alpha = type === 'tRNS';
  }
  return { type: 'png', width: view.getUint32(16), height: view.getUint32(20), alpha };
}

function webp(file: Uint8Array, view: DataView): PictureInfo | null {
  const kind = text(file, 12, 4);
  if (kind === 'VP8X') {
    const size = (at: number) => view.getUint16(at, true) + (view.getUint8(at + 2) << 16) + 1;
    return { type: 'webp', width: size(24), height: size(27), alpha: (view.getUint8(20) & 0x10) !== 0 };
  }
  if (kind === 'VP8L') {
    const bits = view.getUint32(21, true);
    return { type: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, alpha: ((bits >>> 28) & 1) === 1 };
  }
  if (kind === 'VP8 ') return { type: 'webp', width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff, alpha: false };
  return null;
}

function jpeg(file: Uint8Array, view: DataView): PictureInfo | null {
  for (let at = 2; at < file.length; ) {
    const marker = view.getUint16(at);
    const frame = marker >= 0xffc0 && marker <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(marker);
    if (frame) return { type: 'jpeg', width: view.getUint16(at + 7), height: view.getUint16(at + 5), alpha: false };
    if (marker >> 8 !== 0xff) return null;
    at += 2 + view.getUint16(at + 2);
  }
  return null;
}

function avif(file: Uint8Array, view: DataView): PictureInfo | null {
  for (let at = 0; at + 16 <= Math.min(file.length, 4096); at++) {
    if (text(file, at, 4) === 'ispe') return { type: 'avif', width: view.getUint32(at + 8), height: view.getUint32(at + 12), alpha: null };
  }
  return null;
}
