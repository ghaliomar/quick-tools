// "Remove metadata only": drops EXIF, XMP, IPTC, comments and text from JPEG, PNG and WebP files
// without decoding them, so the image data stays byte for byte the same. The ICC profile and
// the parts needed to decode the image are kept. A minimal EXIF block with only the
// orientation is written back when the orientation is not 1, so the image still shows upright.

import { crc32 } from '../../shared/export/crc32';
import { jpegSegments, pngChunks, webpChunks } from './containers';
import type { InputFormat } from './formats';
import { orientationExif, orientationTiff } from './tiff';

function ascii(bytes: Uint8Array, start: number, length: number): string {
  let s = '';
  for (let i = start; i < start + length && i < bytes.length; i++) {
    s += String.fromCharCode(bytes[i] ?? 0);
  }
  return s;
}

function concat(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

/** True for JPEG APPn segments and comments that are kept: JFIF (its thumbnail is dropped), ICC profile and Adobe. */
function keepJpegSegment(bytes: Uint8Array, marker: number, data: number): boolean {
  if (marker === 0xfe) return false;
  if (marker < 0xe0 || marker > 0xef) return true;
  if (marker === 0xe0) return ascii(bytes, data, 5) === 'JFIF\0';
  if (marker === 0xe2) return ascii(bytes, data, 12) === 'ICC_PROFILE\0';
  if (marker === 0xee) return ascii(bytes, data, 5) === 'Adobe';
  return false;
}

function segment(marker: number, payload: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(4 + payload.length);
  out[0] = 0xff;
  out[1] = marker;
  out[2] = (payload.length + 2) >> 8;
  out[3] = (payload.length + 2) & 0xff;
  out.set(payload, 4);
  return out;
}

/**
 * A JFIF APP0 segment with its version, units and density, and no thumbnail: a JFIF header
 * can carry a small preview of the original image, which "Remove metadata only" must not keep.
 */
function jfifWithoutThumbnail(
  bytes: Uint8Array,
  data: number,
  end: number,
): Uint8Array<ArrayBuffer> {
  const payload = new Uint8Array(14);
  payload.set(bytes.subarray(data, Math.min(data + 12, end)));
  return segment(0xe0, payload);
}

/**
 * A JPEG without metadata. Data after the end-of-image marker (such as the extra images some
 * phones append) is dropped too.
 */
export function stripJpeg(bytes: Uint8Array, orientation: number): Uint8Array<ArrayBuffer> {
  const segments = jpegSegments(bytes);
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  const sos = segments.at(-1);
  if (!sos || sos.marker !== 0xda) throw new Error('Damaged JPEG file.');
  let orientationWritten = orientation === 1;
  const writeOrientation = () => {
    if (orientationWritten) return;
    parts.push(segment(0xe1, orientationExif(orientation)));
    orientationWritten = true;
  };
  for (const s of segments) {
    if (s.marker === 0xda) break;
    if (s.marker !== 0xe0) writeOrientation();
    if (!keepJpegSegment(bytes, s.marker, s.data)) continue;
    if (s.marker === 0xe0) parts.push(jfifWithoutThumbnail(bytes, s.data, s.end));
    else parts.push(bytes.subarray(s.start, s.end));
  }
  writeOrientation();

  // From the first scan to the end-of-image marker. Later scans of progressive files come with
  // their own table segments, which are kept; APPn segments and comments between scans are not.
  let copyFrom = sos.start;
  let pos = sos.end;
  for (;;) {
    while (pos < bytes.length && bytes[pos] !== 0xff) pos++;
    if (pos + 1 >= bytes.length) throw new Error('Damaged JPEG file: no end of image.');
    const next = bytes[pos + 1] ?? 0;
    if (next === 0x00 || next === 0xff || (next >= 0xd0 && next <= 0xd7)) {
      pos += next === 0xff ? 1 : 2;
      continue;
    }
    if (next === 0xd9) {
      parts.push(bytes.subarray(copyFrom, pos + 2));
      break;
    }
    if (pos + 4 > bytes.length) throw new Error('Damaged JPEG file.');
    const end = pos + 2 + ((bytes[pos + 2] ?? 0) << 8) + (bytes[pos + 3] ?? 0);
    if (!keepJpegSegment(bytes, next, pos + 4)) {
      parts.push(bytes.subarray(copyFrom, pos));
      copyFrom = end;
    }
    pos = end;
  }
  return concat(parts);
}

/** Ancillary PNG chunks that are kept: color, transparency, physical size and animation. */
const keptPngChunks = new Set([
  'tRNS',
  'gAMA',
  'cHRM',
  'sRGB',
  'iCCP',
  'sBIT',
  'cICP',
  'mDCV',
  'cLLI',
  'pHYs',
  'bKGD',
  'acTL',
  'fcTL',
  'fdAT',
]);

function pngChunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** A PNG without text, EXIF and other ancillary chunks that do not affect how it looks. */
export function stripPng(bytes: Uint8Array, orientation: number): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  let orientationWritten = orientation === 1;
  for (const c of pngChunks(bytes)) {
    if (c.type === 'IDAT' && !orientationWritten) {
      parts.push(pngChunk('eXIf', orientationTiff(orientation)));
      orientationWritten = true;
    }
    const critical = c.type.charCodeAt(0) < 0x61;
    if (critical || keptPngChunks.has(c.type)) parts.push(bytes.subarray(c.start, c.end));
  }
  return concat(parts);
}

/** Chunks of an extended WebP file that are kept: everything needed to show it, and the profile. */
const keptWebpChunks = new Set(['VP8X', 'ICCP', 'ANIM', 'ANMF', 'ALPH', 'VP8 ', 'VP8L']);

function riffChunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(8 + data.length + (data.length & 1));
  for (let i = 0; i < 4; i++) out[i] = type.charCodeAt(i);
  new DataView(out.buffer).setUint32(4, data.length, true);
  out.set(data, 8);
  return out;
}

/** A WebP without EXIF, XMP and unknown chunks, with the VP8X flags and RIFF size updated. */
export function stripWebp(bytes: Uint8Array, orientation: number): Uint8Array<ArrayBuffer> {
  const chunks = webpChunks(bytes);
  const vp8x = chunks.find((c) => c.type === 'VP8X');
  if (!vp8x) {
    // A simple WebP holds only image data and cannot carry metadata.
    if (orientation === 1) return bytes.slice();
    throw new Error('Simple WebP files cannot hold an orientation.');
  }
  const parts: Uint8Array[] = [bytes.subarray(0, 12)];
  for (const c of chunks) {
    if (!keptWebpChunks.has(c.type)) continue;
    if (c.type === 'VP8X') {
      const header = bytes.slice(c.start, c.end);
      const flags = (header[8] ?? 0) & ~0x0c;
      header[8] = orientation === 1 ? flags : flags | 0x08;
      parts.push(header);
    } else {
      parts.push(bytes.subarray(c.start, c.end));
    }
  }
  if (orientation !== 1) parts.push(riffChunk('EXIF', orientationTiff(orientation)));
  const out = concat(parts);
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  return out;
}

/** The file without metadata, for JPEG, PNG and WebP. */
export function stripMetadata(
  format: InputFormat,
  bytes: Uint8Array,
  orientation: number,
): Uint8Array<ArrayBuffer> {
  switch (format) {
    case 'jpeg':
      return stripJpeg(bytes, orientation);
    case 'png':
      return stripPng(bytes, orientation);
    case 'webp':
      return stripWebp(bytes, orientation);
    default:
      throw new Error(
        'Metadata can only be removed without re-encoding from JPEG, PNG and WebP files.',
      );
  }
}
