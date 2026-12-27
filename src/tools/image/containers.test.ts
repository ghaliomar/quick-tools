import { describe, expect, it } from 'vitest';
import { fixture } from '../../../tests/fixtures/image/files.ts';
import { heifOrientation, iccProfile, inspect, orientedSize } from './containers';
import { sniffFormat } from './formats';
import { parseIcc } from './icc';
import { readOrientation } from './tiff';

describe('sniffFormat', () => {
  it.each([
    ['gps.jpg', 'jpeg'],
    ['blocks.png', 'png'],
    ['meta.webp', 'webp'],
    ['p3.avif', 'avif'],
    ['p3.heic', 'heic'],
    ['blocks.heic', 'heic'],
  ])('%s is %s', (name, format) => {
    expect(sniffFormat(fixture(name))).toBe(format);
  });

  it('returns null for other files', () => {
    expect(sniffFormat(new TextEncoder().encode('%PDF-1.7'))).toBeNull();
    expect(sniffFormat(new Uint8Array(0))).toBeNull();
  });
});

describe('inspect', () => {
  it('reads a JPEG with EXIF, GPS, XMP, IPTC and a comment', () => {
    const info = inspect(fixture('gps.jpg'));
    expect(info).toMatchObject({
      format: 'jpeg',
      width: 64,
      height: 48,
      orientation: 6,
      hasExif: true,
      hasXmp: true,
      hasIptc: true,
      hasText: true,
      cmyk: false,
      icc: null,
    });
    expect(orientedSize(info)).toEqual({ width: 48, height: 64 });
    expect(info.exif && readOrientation(info.exif)).toBe(6);
  });

  it('reads a PNG with text chunks, XMP and eXIf', () => {
    const info = inspect(fixture('text.png'));
    expect(info).toMatchObject({
      format: 'png',
      width: 96,
      height: 64,
      orientation: 1,
      hasExif: true,
      hasXmp: true,
      hasText: true,
    });
  });

  it('reads a plain PNG as carrying nothing', () => {
    expect(inspect(fixture('blocks.png'))).toMatchObject({
      hasExif: false,
      hasXmp: false,
      hasIptc: false,
      hasText: false,
      icc: null,
      cicp: null,
    });
  });

  it('reads an extended WebP with a profile, EXIF and XMP', () => {
    const info = inspect(fixture('meta.webp'));
    expect(info).toMatchObject({ format: 'webp', width: 96, height: 64, orientation: 3 });
    expect(info.hasExif && info.hasXmp).toBe(true);
    expect(info.icc && parseIcc(info.icc).name).toBe('Display P3 (test)');
  });

  it('inflates the iCCP profile of a PNG', async () => {
    const info = inspect(fixture('p3.png'));
    expect(info.iccDeflated).toBe(true);
    const icc = await iccProfile(info);
    expect(icc && parseIcc(icc)).toMatchObject({ kind: 'rgb', name: 'Display P3' });
  });

  it('reads the ICC profile of a JPEG from its APP2 segments', () => {
    const info = inspect(fixture('p3.jpg'));
    expect(info.icc && parseIcc(info.icc)).toMatchObject({ kind: 'rgb', name: 'Display P3' });
  });

  it('reads colr boxes of HEIC and AVIF files: an ICC profile or CICP values', () => {
    const heic = inspect(fixture('p3.heic'));
    expect(heic).toMatchObject({ format: 'heic', width: 96, height: 64, orientation: 1 });
    expect(heic.icc && parseIcc(heic.icc).name).toBe('Display P3');
    const avif = inspect(fixture('p3.avif'));
    expect(avif).toMatchObject({ format: 'avif', width: 96, height: 64, orientation: 1 });
    expect(avif.icc && parseIcc(avif.icc).name).toBe('Display P3');
    expect(inspect(fixture('blocks.heic')).cicp).toEqual({
      primaries: 2,
      transfer: 2,
      matrix: 6,
      fullRange: true,
    });
  });

  it('rejects broken files', () => {
    const jpeg = fixture('gps.jpg').slice(0, 30);
    expect(() => inspect(jpeg)).toThrow(/Damaged JPEG/);
    expect(() => inspect(new Uint8Array([1, 2, 3]))).toThrow(/Not a JPEG/);
  });
});

describe('heifOrientation', () => {
  it('maps rotations, anticlockwise, to EXIF orientations', () => {
    expect(heifOrientation([])).toBe(1);
    expect(heifOrientation([{ rotate: 1 }])).toBe(8);
    expect(heifOrientation([{ rotate: 2 }])).toBe(3);
    expect(heifOrientation([{ rotate: 3 }])).toBe(6);
  });

  it('maps mirrors, alone and after a rotation', () => {
    expect(heifOrientation([{ mirror: 0 }])).toBe(2);
    expect(heifOrientation([{ mirror: 1 }])).toBe(4);
    expect(heifOrientation([{ rotate: 1 }, { mirror: 0 }])).toBe(7);
    expect(heifOrientation([{ rotate: 3 }, { mirror: 0 }])).toBe(5);
  });
});
