import { describe, expect, it } from 'vitest';
import { crc32 } from '../../shared/export/crc32';
import { fixture, includes } from '../../../tests/fixtures/image/files.ts';
import { inspect, jpegSegments, pngChunks, webpChunks } from './containers';
import { stripMetadata } from './strip';
import { readOrientation } from './tiff';

/** The only EXIF a stripped file may keep: big-endian TIFF, one IFD, one entry (0x0112). */
const orientationOnly = (o: number) =>
  new Uint8Array([
    0x4d,
    0x4d,
    0,
    42,
    0,
    0,
    0,
    8,
    0,
    1,
    0x01,
    0x12,
    0,
    3,
    0,
    0,
    0,
    1,
    0,
    o,
    0,
    0,
    0,
    0,
    0,
    0,
  ]);

/** The entropy-coded data and tables from the first scan to the end-of-image marker. */
function scanData(bytes: Uint8Array): Uint8Array {
  const sos = jpegSegments(bytes).at(-1);
  if (!sos) throw new Error('no scan');
  let end = bytes.length - 2;
  while (!(bytes[end] === 0xff && bytes[end + 1] === 0xd9)) end--;
  return bytes.subarray(sos.start, end + 2);
}

/** Segments before the first scan, as marker and payload. */
function headerSegments(bytes: Uint8Array) {
  return jpegSegments(bytes)
    .filter((s) => s.marker !== 0xda)
    .map((s) => ({ marker: s.marker, data: bytes.subarray(s.data, s.end) }));
}

describe('stripMetadata: JPEG', () => {
  const input = fixture('gps.jpg');
  const out = stripMetadata('jpeg', input, inspect(input).orientation);

  it('keeps the image data byte for byte', () => {
    expect(scanData(out)).toEqual(scanData(input));
    const tables = (b: Uint8Array) =>
      headerSegments(b).filter(
        (s) => s.marker === 0xdb || s.marker === 0xc4 || s.marker === 0xc2 || s.marker === 0xc0,
      );
    expect(tables(out)).toEqual(tables(input));
  });

  it('removes EXIF, GPS, XMP, IPTC, the comment and data after the image', () => {
    for (const mark of [
      'TestCam',
      'XMP-CREATOR-MARK',
      'IPTC-MARK',
      'COMMENT-MARK',
      'TRAILER-MARK',
      'Photoshop',
      'ns.adobe.com',
    ]) {
      expect(includes(out, mark), mark).toBe(false);
    }
    expect(out.at(-2)).toBe(0xff);
    expect(out.at(-1)).toBe(0xd9);
    expect(headerSegments(out).map((s) => s.marker)).not.toContain(0xed);
    expect(headerSegments(out).map((s) => s.marker)).not.toContain(0xfe);
  });

  it('keeps the orientation as a minimal EXIF block', () => {
    const info = inspect(out);
    expect(info.orientation).toBe(6);
    expect(info.exif).toEqual(orientationOnly(6));
    expect(info).toMatchObject({ hasXmp: false, hasIptc: false, hasText: false });
  });

  it('keeps the ICC profile', () => {
    const p3 = fixture('p3.jpg');
    const stripped = stripMetadata('jpeg', p3, 1);
    expect(inspect(stripped).icc).toEqual(inspect(p3).icc);
    expect(scanData(stripped)).toEqual(scanData(p3));
  });

  it('drops the JFIF thumbnail and keeps the JFIF header', () => {
    const thumb = fixture('thumb.jpg');
    expect(includes(thumb, 'THUMB-MARK')).toBe(true);
    const out1 = stripMetadata('jpeg', thumb, 1);
    expect(includes(out1, 'THUMB-MARK')).toBe(false);
    const app0 = jpegSegments(out1)[0];
    expect(app0?.marker).toBe(0xe0);
    expect([...out1.subarray(app0?.data, app0?.end)]).toEqual([
      0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0,
    ]);
    expect(scanData(out1)).toEqual(scanData(thumb));
  });

  it('removes segments between the scans of a progressive file', () => {
    const scans = fixture('scans.jpg');
    const out1 = stripMetadata('jpeg', scans, 1);
    expect(includes(out1, 'SCAN-COMMENT-MARK')).toBe(false);
    expect(includes(out1, 'XMP-CREATOR-MARK')).toBe(false);
    expect(inspect(out1)).toMatchObject({ hasText: false, hasXmp: false, truncated: false });
  });

  it('writes no EXIF when the orientation is 1', () => {
    const out1 = stripMetadata('jpeg', input, 1);
    expect(includes(out1, 'Exif\0\0')).toBe(false);
    expect(inspect(out1).hasExif).toBe(false);
  });
});

describe('stripMetadata: PNG', () => {
  const input = fixture('text.png');
  const out = stripMetadata('png', input, inspect(input).orientation);
  const idat = (b: Uint8Array) =>
    pngChunks(b)
      .filter((c) => c.type === 'IDAT')
      .map((c) => b.subarray(c.start, c.end));

  it('keeps the image data byte for byte', () => {
    expect(idat(out)).toEqual(idat(input));
  });

  it('removes eXIf, tEXt, zTXt, iTXt and tIME', () => {
    expect(pngChunks(out).map((c) => c.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect(includes(out, 'Exif')).toBe(false);
    expect(includes(out, 'MARK')).toBe(false);
  });

  it('writes valid chunks', () => {
    for (const c of pngChunks(out)) {
      const crc = new DataView(out.buffer).getUint32(c.end - 4);
      expect(crc32(out.subarray(c.start + 4, c.end - 4))).toBe(crc);
    }
  });

  it('keeps the ICC profile and writes an orientation other than 1 as eXIf', () => {
    const p3 = fixture('p3.png');
    const stripped = stripMetadata('png', p3, 8);
    const types = pngChunks(stripped).map((c) => c.type);
    expect(types).toContain('iCCP');
    expect(types.indexOf('eXIf')).toBeLessThan(types.indexOf('IDAT'));
    expect(inspect(stripped).orientation).toBe(8);
    expect(inspect(stripped).exif).toEqual(orientationOnly(8));
    expect(idat(stripped)).toEqual(idat(p3));
  });
});

describe('stripMetadata: WebP', () => {
  const input = fixture('meta.webp');
  const out = stripMetadata('webp', input, inspect(input).orientation);
  const chunk = (b: Uint8Array, type: string) => {
    const c = webpChunks(b).find((x) => x.type === type);
    return c ? b.subarray(c.data, c.data + c.length) : null;
  };

  it('keeps the image data and the ICC profile byte for byte', () => {
    expect(chunk(out, 'VP8 ')).toEqual(chunk(input, 'VP8 '));
    expect(chunk(out, 'ICCP')).toEqual(chunk(input, 'ICCP'));
  });

  it('removes EXIF and XMP and keeps only the orientation', () => {
    expect(webpChunks(out).map((c) => c.type)).toEqual(['VP8X', 'ICCP', 'VP8 ', 'EXIF']);
    const exif = chunk(out, 'EXIF');
    expect(exif && readOrientation(exif)).toBe(3);
    expect(exif).toEqual(orientationOnly(3));
    expect(includes(out, 'TestCam')).toBe(false);
    expect(includes(out, 'XMP-CREATOR-MARK')).toBe(false);
  });

  it('fixes the VP8X flags and the RIFF size', () => {
    const flags = chunk(out, 'VP8X')?.[0] ?? 0;
    expect(flags & 0x20).toBe(0x20);
    expect(flags & 0x08).toBe(0x08);
    expect(flags & 0x04).toBe(0);
    expect(new DataView(out.buffer).getUint32(4, true)).toBe(out.length - 8);
    const plain = stripMetadata('webp', input, 1);
    expect((chunk(plain, 'VP8X')?.[0] ?? 0) & 0x0c).toBe(0);
    expect(webpChunks(plain).map((c) => c.type)).toEqual(['VP8X', 'ICCP', 'VP8 ']);
  });
});

describe('stripMetadata: other formats', () => {
  it('refuses AVIF and HEIC', () => {
    expect(() => stripMetadata('heic', fixture('p3.heic'), 1)).toThrow(/JPEG, PNG and WebP/);
  });
});
