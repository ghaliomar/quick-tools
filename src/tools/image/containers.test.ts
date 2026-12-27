import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { fixture } from '../../../tests/fixtures/image/files.ts';
import {
  heifOrientation,
  iccProfile,
  inflate,
  inspect,
  MAX_ICC_BYTES,
  orientedSize,
} from './containers';
import { sniffFormat } from './formats';
import { parseIcc } from './icc';
import { orientationTiff, readOrientation } from './tiff';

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

  it('maps mirrors (mode 0 top and bottom, mode 1 left and right), alone and after a rotation', () => {
    expect(heifOrientation([{ mirror: 0 }])).toBe(4);
    expect(heifOrientation([{ mirror: 1 }])).toBe(2);
    expect(heifOrientation([{ rotate: 1 }, { mirror: 0 }])).toBe(5);
    expect(heifOrientation([{ rotate: 3 }, { mirror: 0 }])).toBe(7);
    expect(heifOrientation([{ rotate: 3 }, { mirror: 1 }])).toBe(5);
  });

  it.each([2, 5, 7])(
    'reads the orientation heif-enc wrote for EXIF orientation %i',
    (orientation) => {
      const info = inspect(fixture(`orient-${orientation}.avif`));
      expect(info).toMatchObject({ format: 'avif', width: 60, height: 40, orientation });
      expect(info.displayOrientation).toBe(orientation);
    },
  );
});

describe('HEIC orientation', () => {
  it('keeps the shown orientation apart from the one still to apply', () => {
    const info = inspect(fixture('orient-5.heic'));
    expect(info).toMatchObject({ format: 'heic', width: 60, height: 40 });
    expect(info.orientation).toBe(1);
    expect(info.displayOrientation).toBe(5);
    expect(orientedSize(info)).toEqual({ width: 40, height: 60 });
  });
});

describe('HEIF Exif items', () => {
  it('reads the Exif item through iloc', () => {
    const info = inspect(fixture('orient-5.avif'));
    expect(info.hasExif).toBe(true);
    expect(info.exif && readOrientation(info.exif)).toBe(5);
    expect(info.exif && String.fromCharCode(...info.exif.subarray(0, 2))).toBe('MM');
  });
});

describe('JPEG structure', () => {
  it('finds segments between the scans of a progressive file', () => {
    expect(inspect(fixture('scans.jpg'))).toMatchObject({
      hasText: true,
      hasXmp: true,
      truncated: false,
    });
  });

  it('marks a file without an end-of-image marker as cut off', () => {
    expect(inspect(fixture('cut.jpg'))).toMatchObject({ truncated: true, width: 96, height: 64 });
    expect(inspect(fixture('gps.jpg')).truncated).toBe(false);
  });
});

describe('iCCP inflation', () => {
  function pngWithIccp(compressed: Uint8Array): Uint8Array {
    const chunk = (type: string, data: Uint8Array) => {
      const out = new Uint8Array(12 + data.length);
      const v = new DataView(out.buffer);
      v.setUint32(0, data.length);
      for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
      out.set(data, 8);
      return out;
    };
    const ihdr = new Uint8Array(13);
    new DataView(ihdr.buffer).setUint32(0, 1);
    new DataView(ihdr.buffer).setUint32(4, 1);
    ihdr.set([8, 2, 0, 0, 0], 8);
    // Profile name "b", NUL, compression method 0, then the zlib data.
    const iccp = new Uint8Array(3 + compressed.length);
    iccp.set([0x62, 0, 0]);
    iccp.set(compressed, 3);
    const parts = [
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('iCCP', iccp),
      chunk('IEND', new Uint8Array(0)),
    ];
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let pos = 0;
    for (const p of parts) {
      out.set(p, pos);
      pos += p.length;
    }
    return out;
  }

  it('stops inflating past the limit, so a small chunk cannot expand to gigabytes', async () => {
    const bomb = deflateSync(new Uint8Array(64 * 1024 * 1024));
    expect(bomb.length).toBeLessThan(100_000);
    const info = inspect(pngWithIccp(bomb));
    expect(info.iccDeflated).toBe(true);
    await expect(iccProfile(info)).rejects.toThrow(/too large/);
    await expect(inflate(deflateSync(new Uint8Array(MAX_ICC_BYTES + 1)))).rejects.toThrow();
    await expect(inflate(deflateSync(new Uint8Array(1000)))).resolves.toHaveLength(1000);
  });
});

describe('crafted HEIF headers', () => {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const u16 = (n: number) => [(n >>> 8) & 255, n & 255];
  const text = (s: string) => [...s].map((c) => c.charCodeAt(0));
  const box = (type: string, ...body: number[][]) => {
    const data = body.flat();
    return [...u32(8 + data.length), ...text(type), ...data];
  };
  const full = (type: string, version: number, ...body: number[][]) =>
    box(type, [version, 0, 0, 0], ...body);

  /** A HEIF file with one image item (4000 by 25000 pixels, cropped to 16 by 16) and an Exif item in idat. */
  function crafted(brand: 'avif' | 'heic'): Uint8Array {
    const exif = [...u32(6), ...text('Exif\0\0'), ...orientationTiff(3)];
    return new Uint8Array([
      ...box('ftyp', text(brand), u32(0), text('mif1'), text(brand)),
      ...full(
        'meta',
        0,
        full('hdlr', 0, u32(0), text('pict'), u32(0), u32(0), u32(0), [0]),
        full('pitm', 0, u16(1)),
        full(
          'iinf',
          0,
          u16(2),
          full('infe', 2, u16(1), u16(0), text(brand === 'avif' ? 'av01' : 'hvc1'), [0]),
          full('infe', 2, u16(2), u16(0), text('Exif'), [0]),
        ),
        // Version 1: offset and length in 4 bytes, no base offset; construction method 1 (idat).
        full(
          'iloc',
          1,
          [0x44, 0x00],
          u16(1),
          u16(2),
          u16(1),
          u16(0),
          u16(1),
          u32(0),
          u32(exif.length),
        ),
        box('idat', exif),
        box(
          'iprp',
          box(
            'ipco',
            full('ispe', 0, u32(4000), u32(25000)),
            box('clap', u32(16), u32(1), u32(16), u32(1), u32(0), u32(1), u32(0), u32(1)),
          ),
          full('ipma', 0, u32(1), u16(1), [2, 1, 2]),
        ),
      ),
    ]);
  }

  it('counts the full size for the pixel limit, and shows the crop only for HEIC', () => {
    const avif = inspect(crafted('avif'));
    expect(avif).toMatchObject({ format: 'avif', width: 4000, height: 25000, pixels: 100_000_000 });
    const heic = inspect(crafted('heic'));
    expect(heic).toMatchObject({ format: 'heic', width: 16, height: 16, pixels: 100_000_000 });
  });

  it('reads an Exif item stored in idat', () => {
    const info = inspect(crafted('heic'));
    expect(info.hasExif).toBe(true);
    expect(info.exif && readOrientation(info.exif)).toBe(3);
  });
});
