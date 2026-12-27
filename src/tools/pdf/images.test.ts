import { describe, expect, it } from 'vitest';
import { defaultPageSize, jpegOrientation, placeImage } from './images';

describe('placeImage', () => {
  it('fits an image on A4 with a margin, in landscape when wide', () => {
    const { page, box } = placeImage(40, 20, { size: 'a4', margin: true });
    expect(page).toEqual([841.89, 595.28]);
    expect(box.map((n) => Math.round(n * 100) / 100)).toEqual([28.35, 101.34, 785.19, 392.6]);
  });
  it('fits on Letter without a margin', () => {
    const { page, box } = placeImage(100, 300, { size: 'letter', margin: false });
    expect(page).toEqual([612, 792]);
    expect(box[3]).toBeCloseTo(792);
    expect(box[0]).toBeCloseTo((612 - 264) / 2);
  });
  it('makes a page the size of the image', () => {
    expect(placeImage(40, 20, { size: 'image', margin: true })).toEqual({
      page: [86.7, 71.7],
      box: [28.35, 28.35, 30, 15],
    });
  });
});

describe('defaultPageSize', () => {
  it('picks Letter for North America', () => {
    expect(defaultPageSize('en-US')).toBe('letter');
    expect(defaultPageSize('es-MX')).toBe('letter');
    expect(defaultPageSize('en-GB')).toBe('a4');
    expect(defaultPageSize('')).toBe('a4');
  });
});

/** A JPEG start with an APP1 EXIF segment holding one orientation entry. */
function exifJpeg(orientation: number, littleEndian: boolean): Uint8Array {
  const tiff = new DataView(new ArrayBuffer(26));
  tiff.setUint16(0, littleEndian ? 0x4949 : 0x4d4d);
  tiff.setUint16(2, 42, littleEndian);
  tiff.setUint32(4, 8, littleEndian);
  tiff.setUint16(8, 1, littleEndian);
  tiff.setUint16(10, 0x0112, littleEndian);
  tiff.setUint16(12, 3, littleEndian);
  tiff.setUint32(14, 1, littleEndian);
  tiff.setUint16(18, orientation, littleEndian);
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...new Uint8Array(tiff.buffer)];
  const len = body.length + 2;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 255, ...body, 0xff, 0xda, 0, 2]);
}

describe('jpegOrientation', () => {
  it('reads the EXIF orientation', () => {
    expect(jpegOrientation(exifJpeg(6, true))).toBe(6);
    expect(jpegOrientation(exifJpeg(3, false))).toBe(3);
    expect(jpegOrientation(exifJpeg(9, true))).toBe(1);
    expect(jpegOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBe(1);
    expect(jpegOrientation(new Uint8Array([0x89, 0x50]))).toBe(1);
  });
});
