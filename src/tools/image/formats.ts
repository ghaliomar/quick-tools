// The image formats the tool opens and writes, and how to tell them apart by their first bytes.

export type InputFormat = 'jpeg' | 'png' | 'webp' | 'avif' | 'heic';
export type OutputFormat = 'jpeg' | 'png' | 'webp' | 'avif';

export const outputFormats: readonly OutputFormat[] = ['jpeg', 'png', 'webp', 'avif'];

export const formatNames: Record<InputFormat, string> = {
  jpeg: 'JPEG',
  png: 'PNG',
  webp: 'WebP',
  avif: 'AVIF',
  heic: 'HEIC',
};

export const extensions: Record<OutputFormat, string> = {
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
  avif: 'avif',
};

export const mimeTypes: Record<OutputFormat, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
};

/** What the file picker and the drop area accept, as extensions and MIME types. */
export const acceptedTypes = [
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.avif',
  '.heic',
  '.heif',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
];

/** Limits for one batch. */
export const limits = {
  files: 200,
  bytes: 50 * 1024 * 1024,
  pixels: 100_000_000,
  /** Above this many pixels an image is processed alone, with no other work running. */
  alonePixels: 40_000_000,
  workers: 2,
};

function ascii(bytes: Uint8Array, start: number, length: number): string {
  let s = '';
  for (let i = start; i < start + length && i < bytes.length; i++) {
    s += String.fromCharCode(bytes[i] ?? 0);
  }
  return s;
}

const heifBrands = new Set([
  'heic',
  'heix',
  'heim',
  'heis',
  'hevc',
  'hevx',
  'mif1',
  'msf1',
  'mif2',
]);
const avifBrands = new Set(['avif', 'avis']);

/**
 * The format of a file from its first bytes, or null for anything else. HEIF files are AVIF
 * when an AVIF brand is listed and HEIC otherwise.
 */
export function sniffFormat(bytes: Uint8Array): InputFormat | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (ascii(bytes, 0, 8) === '\x89PNG\r\n\x1a\n') return 'png';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'webp';
  if (ascii(bytes, 4, 4) === 'ftyp') {
    const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
    const end = Math.min(size, bytes.length);
    const brands = [ascii(bytes, 8, 4)];
    for (let i = 16; i + 4 <= end; i += 4) brands.push(ascii(bytes, i, 4));
    if (brands.some((b) => avifBrands.has(b))) return 'avif';
    if (brands.some((b) => heifBrands.has(b))) return 'heic';
  }
  return null;
}
