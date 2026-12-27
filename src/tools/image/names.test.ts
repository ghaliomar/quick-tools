import { describe, expect, it } from 'vitest';
import { outputName, uniqueNames } from './names';

describe('outputName', () => {
  it('keeps the base name and puts the new extension', () => {
    expect(outputName('IMG_0042.HEIC', 'jpg')).toBe('IMG_0042.jpg');
    expect(outputName('photo.final.png', 'webp')).toBe('photo.final.webp');
    expect(outputName('scan', 'png')).toBe('scan.png');
    expect(outputName('.hidden', 'png')).toBe('.hidden.png');
  });
});

describe('uniqueNames', () => {
  it('numbers repeated names from 2, ignoring case', () => {
    expect(uniqueNames(['a.jpg', 'b.jpg', 'A.jpg', 'a.jpg'])).toEqual([
      'a.jpg',
      'b.jpg',
      'A-2.jpg',
      'a-3.jpg',
    ]);
  });

  it('skips numbers that another file already has', () => {
    expect(uniqueNames(['a.jpg', 'a.jpg', 'a-2.jpg'])).toEqual(['a.jpg', 'a-3.jpg', 'a-2.jpg']);
  });

  it('handles names without an extension', () => {
    expect(uniqueNames(['scan', 'scan'])).toEqual(['scan', 'scan-2']);
  });
});
