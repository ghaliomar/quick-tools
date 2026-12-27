import { describe, expect, it } from 'vitest';
import { fixture } from '../../../tests/fixtures/image/files.ts';
import { inspect } from './containers';
import { exifAsJpeg, exifFacts, profileName, summarize } from './summary';

describe('summarize', () => {
  it('lists camera, date, GPS and metadata kinds of a JPEG', async () => {
    const bytes = fixture('gps.jpg');
    expect(await summarize(inspect(bytes), bytes)).toEqual({
      camera: 'TestCam One',
      date: '2024-05-06 12:30',
      gps: true,
      profile: null,
      carries: ['EXIF', 'XMP', 'IPTC', 'comments'],
    });
  });

  it('reads the EXIF of PNG and WebP files', async () => {
    const png = fixture('text.png');
    expect(await summarize(inspect(png), png)).toMatchObject({
      camera: 'TestCam One',
      gps: true,
      carries: ['EXIF', 'XMP', 'text'],
    });
    const webp = fixture('meta.webp');
    expect(await summarize(inspect(webp), webp)).toMatchObject({
      camera: 'TestCam One',
      gps: true,
      profile: 'Display P3 (test)',
    });
  });

  it('reads the Exif item of HEIF files libheif wrote', async () => {
    const avif = fixture('orient-5.avif');
    expect(await summarize(inspect(avif), avif)).toMatchObject({
      camera: 'TestCam One',
      date: '2024-05-06 12:30',
      gps: true,
      carries: ['EXIF'],
    });
  });

  it('names a color profile only when it is not sRGB', async () => {
    const p3 = fixture('p3.heic');
    expect((await summarize(inspect(p3), p3)).profile).toBe('Display P3');
    const plain = fixture('blocks.heic');
    expect(await summarize(inspect(plain), plain)).toMatchObject({ profile: null, gps: false });
  });
});

describe('exifFacts', () => {
  it('leaves out a make the model repeats', () => {
    expect(exifFacts({ Make: 'Canon', Model: 'Canon EOS R6' }).camera).toBe('Canon EOS R6');
    expect(exifFacts({ Make: 'Apple', Model: 'iPhone 15 Pro' }).camera).toBe('Apple iPhone 15 Pro');
    expect(exifFacts({ Make: 'NIKON CORPORATION', Model: 'NIKON Z 6' }).camera).toBe('NIKON Z 6');
    expect(exifFacts({}).camera).toBeNull();
  });

  it('reads dates and GPS', () => {
    expect(exifFacts({ DateTimeOriginal: new Date(2024, 4, 6, 9, 5) }).date).toBe(
      '2024-05-06 09:05',
    );
    expect(exifFacts({ latitude: 40.7 }).gps).toBe(true);
    expect(exifFacts(undefined)).toEqual({ camera: null, date: null, gps: false });
  });
});

describe('profileName', () => {
  it('says when a profile is not converted', () => {
    expect(profileName({ kind: 'unsupported', name: '', space: 'CMYK' })).toBe(
      'CMYK profile (not converted)',
    );
    expect(profileName({ kind: 'unsupported', name: 'Cube', space: 'RGB' })).toBe(
      'Cube (not converted)',
    );
    expect(profileName(null)).toBeNull();
  });
});

describe('exifAsJpeg', () => {
  it('wraps TIFF bytes in SOI, APP1 and EOI', () => {
    const out = exifAsJpeg(new Uint8Array([0x4d, 0x4d, 0, 42]));
    expect([...out]).toEqual([
      0xff, 0xd8, 0xff, 0xe1, 0, 12, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0xff, 0xd9,
    ]);
  });
});
