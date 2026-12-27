import { describe, expect, it } from 'vitest';
import { applyOrientation, crop, fillWhite, hasTransparency, type Pixels } from './pixels';

// A 3 by 2 image whose pixels are numbered 1 to 6 in the red channel:
//   1 2 3
//   4 5 6
function numbered(): Pixels {
  const data = new Uint8ClampedArray(3 * 2 * 4);
  for (let i = 0; i < 6; i++) data.set([i + 1, 0, 0, 255], i * 4);
  return { data, width: 3, height: 2 };
}

function rows(image: Pixels): number[][] {
  const out: number[][] = [];
  for (let y = 0; y < image.height; y++) {
    const row: number[] = [];
    for (let x = 0; x < image.width; x++) row.push(image.data[(y * image.width + x) * 4] ?? -1);
    out.push(row);
  }
  return out;
}

describe('applyOrientation', () => {
  it.each([
    [
      1,
      [
        [1, 2, 3],
        [4, 5, 6],
      ],
    ],
    [
      2,
      [
        [3, 2, 1],
        [6, 5, 4],
      ],
    ],
    [
      3,
      [
        [6, 5, 4],
        [3, 2, 1],
      ],
    ],
    [
      4,
      [
        [4, 5, 6],
        [1, 2, 3],
      ],
    ],
    [
      5,
      [
        [1, 4],
        [2, 5],
        [3, 6],
      ],
    ],
    [
      6,
      [
        [4, 1],
        [5, 2],
        [6, 3],
      ],
    ],
    [
      7,
      [
        [6, 3],
        [5, 2],
        [4, 1],
      ],
    ],
    [
      8,
      [
        [3, 6],
        [2, 5],
        [1, 4],
      ],
    ],
  ])('orientation %i', (orientation, expected) => {
    const out = applyOrientation(numbered(), orientation);
    expect(rows(out)).toEqual(expected);
    expect([out.width, out.height]).toEqual(orientation >= 5 ? [2, 3] : [3, 2]);
  });

  it('returns the input for orientation 1 and unknown values', () => {
    const image = numbered();
    expect(applyOrientation(image, 1)).toBe(image);
    expect(applyOrientation(image, 9)).toBe(image);
  });
});

describe('crop', () => {
  it('cuts out a rectangle', () => {
    expect(rows(crop(numbered(), 1, 0, 2, 2))).toEqual([
      [2, 3],
      [5, 6],
    ]);
  });
});

describe('fillWhite', () => {
  it('blends onto white and makes pixels opaque', () => {
    const image = {
      data: new Uint8ClampedArray([0, 0, 0, 0, 0, 0, 0, 128, 10, 20, 30, 255]),
      width: 3,
      height: 1,
    };
    expect(hasTransparency(image)).toBe(true);
    fillWhite(image);
    expect([...image.data]).toEqual([255, 255, 255, 255, 127, 127, 127, 255, 10, 20, 30, 255]);
    expect(hasTransparency(image)).toBe(false);
  });
});
