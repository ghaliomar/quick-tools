// Reading what an image file carries without decoding its pixels: size, orientation, color
// profile and metadata, for JPEG, PNG, WebP and HEIF (HEIC and AVIF) files.

import { sniffFormat, type InputFormat } from './formats';
import { readOrientation, tiffBytes } from './tiff';

/** Color description by code points (ITU-T H.273), as AVIF and HEIC `colr` boxes of type nclx hold it. */
export interface Cicp {
  primaries: number;
  transfer: number;
  matrix: number;
  fullRange: boolean;
}

export interface ImageInfo {
  format: InputFormat;
  /** Size as stored, before orientation is applied. */
  width: number;
  height: number;
  /**
   * EXIF orientation (1 to 8) still to apply after decoding. HEIC is always 1: libheif applies
   * the file's rotation and mirroring while decoding.
   */
  orientation: number;
  /** Embedded ICC profile. In PNG files it is still deflated; see `iccDeflated`. */
  icc: Uint8Array | null;
  iccDeflated: boolean;
  cicp: Cicp | null;
  /** TIFF bytes of the EXIF block (JPEG, PNG and WebP). */
  exif: Uint8Array | null;
  hasExif: boolean;
  hasXmp: boolean;
  hasIptc: boolean;
  /** JPEG comments and PNG text chunks. */
  hasText: boolean;
  animated: boolean;
  /** A JPEG with four color components (CMYK or YCCK). */
  cmyk: boolean;
}

function blank(format: InputFormat): ImageInfo {
  return {
    format,
    width: 0,
    height: 0,
    orientation: 1,
    icc: null,
    iccDeflated: false,
    cicp: null,
    exif: null,
    hasExif: false,
    hasXmp: false,
    hasIptc: false,
    hasText: false,
    animated: false,
    cmyk: false,
  };
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  let s = '';
  for (let i = start; i < start + length && i < bytes.length; i++) {
    s += String.fromCharCode(bytes[i] ?? 0);
  }
  return s;
}

function startsWith(bytes: Uint8Array, start: number, text: string): boolean {
  return ascii(bytes, start, text.length) === text;
}

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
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

export interface JpegSegment {
  marker: number;
  /** Offset of the 0xFF that starts the marker. */
  start: number;
  /** Offset just past the segment (for SOS, past its header only). */
  end: number;
  /** Offset of the payload, after the length field. */
  data: number;
}

/**
 * The marker segments of a JPEG file from SOI up to and including the first SOS header.
 * Throws when the structure is broken.
 */
export function jpegSegments(bytes: Uint8Array): JpegSegment[] {
  const dv = view(bytes);
  const segments: JpegSegment[] = [];
  let pos = 2;
  while (pos < bytes.length) {
    if (bytes[pos] !== 0xff) throw new Error('Damaged JPEG file.');
    while (bytes[pos] === 0xff) pos++;
    const start = pos - 1;
    const marker = bytes[pos] ?? 0;
    pos++;
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) continue;
    if (marker === 0xd9) break;
    if (pos + 2 > bytes.length) throw new Error('Damaged JPEG file.');
    const length = dv.getUint16(pos);
    const end = pos + length;
    if (length < 2 || end > bytes.length) throw new Error('Damaged JPEG file.');
    segments.push({ marker, start, end, data: pos + 2 });
    pos = end;
    if (marker === 0xda) break;
  }
  return segments;
}

const ICC_TAG = 'ICC_PROFILE\0';
const XMP_TAG = 'http://ns.adobe.com/xap/1.0/\0';
const XMP_EXT_TAG = 'http://ns.adobe.com/xmp/extension/\0';

function inspectJpeg(bytes: Uint8Array): ImageInfo {
  const info = blank('jpeg');
  const dv = view(bytes);
  const icc: { seq: number; data: Uint8Array }[] = [];
  for (const s of jpegSegments(bytes)) {
    const m = s.marker;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      info.height = dv.getUint16(s.data + 1);
      info.width = dv.getUint16(s.data + 3);
      info.cmyk = bytes[s.data + 5] === 4;
    } else if (m === 0xe1 && startsWith(bytes, s.data, 'Exif\0')) {
      info.hasExif = true;
      info.exif ??= tiffBytes(bytes.subarray(s.data, s.end));
    } else if (
      m === 0xe1 &&
      (startsWith(bytes, s.data, XMP_TAG) || startsWith(bytes, s.data, XMP_EXT_TAG))
    ) {
      info.hasXmp = true;
    } else if (m === 0xe2 && startsWith(bytes, s.data, ICC_TAG)) {
      const at = s.data + ICC_TAG.length;
      icc.push({ seq: bytes[at] ?? 0, data: bytes.subarray(at + 2, s.end) });
    } else if (m === 0xed && startsWith(bytes, s.data, 'Photoshop 3.0\0')) {
      info.hasIptc = true;
    } else if (m === 0xfe) {
      info.hasText = true;
    }
  }
  if (icc.length > 0) info.icc = concat(icc.sort((a, b) => a.seq - b.seq).map((c) => c.data));
  if (info.exif) info.orientation = readOrientation(info.exif);
  return info;
}

export interface PngChunk {
  type: string;
  /** Offset of the length field. */
  start: number;
  /** Offset just past the CRC. */
  end: number;
  data: number;
  length: number;
}

/** The chunks of a PNG file up to and including IEND. Throws when the structure is broken. */
export function pngChunks(bytes: Uint8Array): PngChunk[] {
  const dv = view(bytes);
  const chunks: PngChunk[] = [];
  let pos = 8;
  while (pos + 12 <= bytes.length) {
    const length = dv.getUint32(pos);
    const type = ascii(bytes, pos + 4, 4);
    const end = pos + 12 + length;
    if (end > bytes.length) throw new Error('Damaged PNG file.');
    chunks.push({ type, start: pos, end, data: pos + 8, length });
    pos = end;
    if (type === 'IEND') return chunks;
  }
  throw new Error('Damaged PNG file.');
}

function inspectPng(bytes: Uint8Array): ImageInfo {
  const info = blank('png');
  const dv = view(bytes);
  for (const c of pngChunks(bytes)) {
    const data = bytes.subarray(c.data, c.data + c.length);
    switch (c.type) {
      case 'IHDR':
        info.width = dv.getUint32(c.data);
        info.height = dv.getUint32(c.data + 4);
        break;
      case 'iCCP': {
        const nul = data.indexOf(0);
        if (nul > 0 && data[nul + 1] === 0) {
          info.icc = data.subarray(nul + 2);
          info.iccDeflated = true;
        }
        break;
      }
      case 'cICP':
        info.cicp = {
          primaries: data[0] ?? 0,
          transfer: data[1] ?? 0,
          matrix: data[2] ?? 0,
          fullRange: data[3] === 1,
        };
        break;
      case 'eXIf':
        info.hasExif = true;
        info.exif = tiffBytes(data);
        break;
      case 'iTXt':
        if (startsWith(data, 0, 'XML:com.adobe.xmp\0')) info.hasXmp = true;
        else info.hasText = true;
        break;
      case 'tEXt':
      case 'zTXt':
        if (startsWith(data, 0, 'Raw profile type iptc\0')) info.hasIptc = true;
        else if (startsWith(data, 0, 'Raw profile type exif\0')) info.hasExif = true;
        else if (startsWith(data, 0, 'Raw profile type xmp\0')) info.hasXmp = true;
        else info.hasText = true;
        break;
      case 'acTL':
        info.animated = true;
        break;
    }
  }
  if (info.exif) info.orientation = readOrientation(info.exif);
  return info;
}

export interface RiffChunk {
  type: string;
  start: number;
  /** Offset just past the chunk, padding included. */
  end: number;
  data: number;
  length: number;
}

/** The chunks of a WebP file. Throws when the structure is broken. */
export function webpChunks(bytes: Uint8Array): RiffChunk[] {
  const dv = view(bytes);
  const total = Math.min(bytes.length, 8 + dv.getUint32(4, true));
  const chunks: RiffChunk[] = [];
  let pos = 12;
  while (pos + 8 <= total) {
    const type = ascii(bytes, pos, 4);
    const length = dv.getUint32(pos + 4, true);
    const end = pos + 8 + length + (length & 1);
    if (pos + 8 + length > bytes.length) throw new Error('Damaged WebP file.');
    chunks.push({ type, start: pos, end: Math.min(end, bytes.length), data: pos + 8, length });
    pos = end;
  }
  if (chunks.length === 0) throw new Error('Damaged WebP file.');
  return chunks;
}

function inspectWebp(bytes: Uint8Array): ImageInfo {
  const info = blank('webp');
  const dv = view(bytes);
  for (const c of webpChunks(bytes)) {
    switch (c.type) {
      case 'VP8X':
        info.width = 1 + (dv.getUint32(c.data + 4, true) & 0xffffff);
        info.height = 1 + (dv.getUint32(c.data + 7, true) & 0xffffff);
        info.animated = ((bytes[c.data] ?? 0) & 0x02) !== 0;
        break;
      case 'VP8 ':
        if (info.width === 0) {
          info.width = dv.getUint16(c.data + 6, true) & 0x3fff;
          info.height = dv.getUint16(c.data + 8, true) & 0x3fff;
        }
        break;
      case 'VP8L':
        if (info.width === 0) {
          const bits = dv.getUint32(c.data + 1, true);
          info.width = (bits & 0x3fff) + 1;
          info.height = ((bits >>> 14) & 0x3fff) + 1;
        }
        break;
      case 'ICCP':
        info.icc = bytes.subarray(c.data, c.data + c.length);
        break;
      case 'EXIF':
        info.hasExif = true;
        info.exif = tiffBytes(bytes.subarray(c.data, c.data + c.length));
        break;
      case 'XMP ':
        info.hasXmp = true;
        break;
      case 'ANIM':
      case 'ANMF':
        info.animated = true;
        break;
    }
  }
  if (info.exif) info.orientation = readOrientation(info.exif);
  return info;
}

interface Box {
  type: string;
  /** Offset of the payload, after the size and type (and the 64-bit size when used). */
  data: number;
  end: number;
}

function boxes(bytes: Uint8Array, start: number, end: number): Box[] {
  const dv = view(bytes);
  const out: Box[] = [];
  let pos = start;
  while (pos + 8 <= end) {
    let size = dv.getUint32(pos);
    const type = ascii(bytes, pos + 4, 4);
    let data = pos + 8;
    if (size === 1) {
      if (pos + 16 > end) break;
      size = Number(dv.getBigUint64(pos + 8));
      data = pos + 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < data - pos || pos + size > end) throw new Error('Damaged HEIF file.');
    out.push({ type, data, end: pos + size });
    pos += size;
  }
  return out;
}

/** Composes HEIF rotation (`irot`) and mirroring (`imir`), in file order, into an EXIF orientation. */
export function heifOrientation(
  transforms: readonly ({ rotate: number } | { mirror: 0 | 1 })[],
): number {
  // Track where the stored image's top-left corner and its x direction end up, as an EXIF
  // orientation: a rotation by 90 degrees anticlockwise, then by 180, by 270, and the two
  // mirrors, as permutations of the eight orientations.
  const rotateCcw: Record<number, number> = { 1: 8, 2: 5, 3: 6, 4: 7, 5: 4, 6: 1, 7: 2, 8: 3 };
  const flipH: Record<number, number> = { 1: 2, 2: 1, 3: 4, 4: 3, 5: 6, 6: 5, 7: 8, 8: 7 };
  const flipV: Record<number, number> = { 1: 4, 2: 3, 3: 2, 4: 1, 5: 8, 6: 7, 7: 6, 8: 5 };
  let o = 1;
  for (const t of transforms) {
    if ('rotate' in t) {
      for (let i = 0; i < ((t.rotate % 4) + 4) % 4; i++) o = rotateCcw[o] ?? o;
    } else {
      o = (t.mirror === 0 ? flipH : flipV)[o] ?? o;
    }
  }
  return o;
}

function inspectHeif(bytes: Uint8Array, format: 'avif' | 'heic'): ImageInfo {
  const info = blank(format);
  const dv = view(bytes);
  const top = boxes(bytes, 0, bytes.length);
  const ftyp = top.find((b) => b.type === 'ftyp');
  if (ftyp && ascii(bytes, ftyp.data, 4) === 'avis') info.animated = true;
  const meta = top.find((b) => b.type === 'meta');
  if (!meta) throw new Error('Damaged HEIF file.');
  const metaBoxes = boxes(bytes, meta.data + 4, meta.end);
  const find = (type: string) => metaBoxes.find((b) => b.type === type);

  let primary = -1;
  const pitm = find('pitm');
  if (pitm)
    primary = bytes[pitm.data] === 0 ? dv.getUint16(pitm.data + 4) : dv.getUint32(pitm.data + 4);

  const iinf = find('iinf');
  if (iinf) {
    const version = bytes[iinf.data] ?? 0;
    const first = iinf.data + 4 + (version === 0 ? 2 : 4);
    for (const infe of boxes(bytes, first, iinf.end)) {
      if (infe.type !== 'infe') continue;
      const v = bytes[infe.data] ?? 0;
      if (v < 2) continue;
      const typeAt = infe.data + 4 + (v === 2 ? 2 : 4) + 2;
      const itemType = ascii(bytes, typeAt, 4);
      if (itemType === 'Exif') info.hasExif = true;
      if (itemType === 'mime') {
        const rest = ascii(bytes, typeAt + 4, Math.min(infe.end - typeAt - 4, 200));
        if (rest.includes('application/rdf+xml')) info.hasXmp = true;
      }
    }
  }

  const iprp = find('iprp');
  if (!iprp) return info;
  const iprpBoxes = boxes(bytes, iprp.data, iprp.end);
  const ipco = iprpBoxes.find((b) => b.type === 'ipco');
  const ipma = iprpBoxes.find((b) => b.type === 'ipma');
  if (!ipco || !ipma) return info;
  const properties = boxes(bytes, ipco.data, ipco.end);

  const version = bytes[ipma.data] ?? 0;
  const flags = (bytes[ipma.data + 3] ?? 0) & 1;
  let pos = ipma.data + 4;
  const entries = dv.getUint32(pos);
  pos += 4;
  const transforms: ({ rotate: number } | { mirror: 0 | 1 })[] = [];
  for (let e = 0; e < entries; e++) {
    const item = version < 1 ? dv.getUint16(pos) : dv.getUint32(pos);
    pos += version < 1 ? 2 : 4;
    const count = bytes[pos] ?? 0;
    pos += 1;
    for (let a = 0; a < count; a++) {
      const index = flags ? dv.getUint16(pos) & 0x7fff : (bytes[pos] ?? 0) & 0x7f;
      pos += flags ? 2 : 1;
      if (item !== primary || index === 0) continue;
      const prop = properties[index - 1];
      if (!prop) continue;
      if (prop.type === 'ispe') {
        info.width = dv.getUint32(prop.data + 4);
        info.height = dv.getUint32(prop.data + 8);
      } else if (prop.type === 'colr') {
        const kind = ascii(bytes, prop.data, 4);
        if (kind === 'prof' || kind === 'rICC') {
          info.icc = bytes.subarray(prop.data + 4, prop.end);
        } else if (kind === 'nclx') {
          info.cicp = {
            primaries: dv.getUint16(prop.data + 4),
            transfer: dv.getUint16(prop.data + 6),
            matrix: dv.getUint16(prop.data + 8),
            fullRange: ((bytes[prop.data + 10] ?? 0) & 0x80) !== 0,
          };
        }
      } else if (prop.type === 'irot') {
        transforms.push({ rotate: (bytes[prop.data] ?? 0) & 3 });
      } else if (prop.type === 'imir') {
        transforms.push({ mirror: ((bytes[prop.data] ?? 0) & 1) as 0 | 1 });
      }
    }
  }
  // libheif applies rotation and mirroring for HEIC. The AVIF decoder does not.
  if (format === 'avif') info.orientation = heifOrientation(transforms);
  return info;
}

/** What a file carries, read from its structure. Throws for other formats and broken files. */
export function inspect(bytes: Uint8Array): ImageInfo {
  const format = sniffFormat(bytes);
  switch (format) {
    case 'jpeg':
      return inspectJpeg(bytes);
    case 'png':
      return inspectPng(bytes);
    case 'webp':
      return inspectWebp(bytes);
    case 'avif':
    case 'heic':
      return inspectHeif(bytes, format);
    case null:
      throw new Error('Not a JPEG, PNG, WebP, AVIF or HEIC file.');
  }
}

/** Size after orientation: orientations 5 to 8 swap width and height. */
export function orientedSize(info: Pick<ImageInfo, 'width' | 'height' | 'orientation'>): {
  width: number;
  height: number;
} {
  return info.orientation >= 5
    ? { width: info.height, height: info.width }
    : { width: info.width, height: info.height };
}

/** Inflates zlib data, as PNG iCCP chunks hold the profile. */
export async function inflate(data: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The ICC profile bytes, inflated when needed, or null. */
export async function iccProfile(info: ImageInfo): Promise<Uint8Array | null> {
  if (!info.icc) return null;
  return info.iccDeflated ? inflate(info.icc) : info.icc;
}
