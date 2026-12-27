// The TIFF structure inside EXIF blocks: reading the orientation tag, and writing a block that
// holds only an orientation.

const ORIENTATION = 0x0112;

/** EXIF data as JPEG APP1 segments and some WebP files carry it, before the TIFF header. */
const EXIF_PREFIX = [0x45, 0x78, 0x69, 0x66, 0, 0];

/** The TIFF bytes of an EXIF block, with an `Exif\0\0` prefix removed when there is one. */
export function tiffBytes(block: Uint8Array): Uint8Array {
  return EXIF_PREFIX.every((b, i) => block[i] === b) ? block.subarray(6) : block;
}

/** True when the bytes start with `Exif\0\0`. */
export function hasExifPrefix(block: Uint8Array): boolean {
  return EXIF_PREFIX.every((b, i) => block[i] === b);
}

/**
 * The orientation (1 to 8) in the first IFD of TIFF bytes, or 1 when there is none or the
 * data cannot be read.
 */
export function readOrientation(tiff: Uint8Array): number {
  if (tiff.length < 8) return 1;
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const order = view.getUint16(0);
  if (order !== 0x4949 && order !== 0x4d4d) return 1;
  const le = order === 0x4949;
  if (view.getUint16(2, le) !== 42) return 1;
  const ifd = view.getUint32(4, le);
  if (ifd + 2 > tiff.length) return 1;
  const count = view.getUint16(ifd, le);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > tiff.length) return 1;
    if (view.getUint16(entry, le) !== ORIENTATION) continue;
    const type = view.getUint16(entry + 2, le);
    const value = type === 3 ? view.getUint16(entry + 8, le) : view.getUint32(entry + 8, le);
    return value >= 1 && value <= 8 ? value : 1;
  }
  return 1;
}

/** TIFF bytes (big-endian) with one IFD that holds only the orientation tag. */
export function orientationTiff(orientation: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(26);
  const view = new DataView(out.buffer);
  view.setUint16(0, 0x4d4d);
  view.setUint16(2, 42);
  view.setUint32(4, 8);
  view.setUint16(8, 1);
  view.setUint16(10, ORIENTATION);
  view.setUint16(12, 3);
  view.setUint32(14, 1);
  view.setUint16(18, orientation);
  view.setUint32(22, 0);
  return out;
}

/** `Exif\0\0` followed by `orientationTiff`, as a JPEG APP1 segment holds it. */
export function orientationExif(orientation: number): Uint8Array<ArrayBuffer> {
  const tiff = orientationTiff(orientation);
  const out = new Uint8Array(6 + tiff.length);
  out.set(EXIF_PREFIX);
  out.set(tiff, 6);
  return out;
}
