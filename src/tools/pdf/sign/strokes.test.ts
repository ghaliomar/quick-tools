import { describe, expect, it } from 'vitest';
import {
  addPoint,
  alphaBounds,
  knockOutWhite,
  padFit,
  pressureOf,
  segments,
  strokeWidth,
  type Stroke,
} from './strokes';

describe('strokes', () => {
  it('fits strokes drawn at one size into another', () => {
    expect(padFit(260, 130, 520, 130)).toBe(0.5);
    expect(padFit(260, 130, 0, 0)).toBe(1);
  });
  it('reads pen pressure and widths', () => {
    expect(pressureOf('pen', 0.8)).toBe(0.8);
    expect(pressureOf('mouse', 0.8)).toBe(0.5);
    expect(strokeWidth('pen', 2)).toBe(1.3);
  });
  it('skips points less than a pixel apart', () => {
    const s: Stroke = { width: 2, points: [{ x: 0, y: 0, p: 0.5 }] };
    expect(addPoint(s, { x: 0.5, y: 0, p: 0.5 }, 1)).toBe(false);
    expect(addPoint(s, { x: 0.5, y: 0, p: 0.5 }, 4)).toBe(true);
    expect(s.points).toHaveLength(2);
  });
  it('draws smooth curves through the midpoints, and dots for single points', () => {
    expect(segments({ width: 2, points: [{ x: 1, y: 2, p: 0.5 }] })).toEqual([
      { dot: [1, 2], radius: 1 },
    ]);
    const segs = segments({
      width: 2,
      points: [
        { x: 0, y: 0, p: 0.5 },
        { x: 10, y: 0, p: 0.5 },
        { x: 10, y: 10, p: 1 },
      ],
    });
    expect(segs).toHaveLength(2);
    expect(segs[1]).toMatchObject({ from: [5, 0], control: [10, 0], to: [10, 5], end: [10, 10] });
    expect((segs[1] as { width: number }).width).toBeCloseTo(2 * (0.55 + 0.9 * 0.75));
  });
});

describe('pictures', () => {
  it('finds the drawn pixels', () => {
    const w = 10;
    const data = new Uint8ClampedArray(w * w * 4);
    data[(3 * w + 4) * 4 + 3] = 255;
    data[(5 * w + 6) * 4 + 3] = 255;
    expect(alphaBounds(data, w, w, 1)).toEqual([3, 2, 7, 6]);
    expect(alphaBounds(new Uint8ClampedArray(16), 2, 2, 1)).toBeNull();
  });
  it('makes paper white transparent with soft edges', () => {
    const px = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 212, 213, 214, 255]);
    knockOutWhite(px);
    expect([px[3], px[7], px[11]]).toEqual([0, 255, Math.round((255 * 22) / 45)]);
  });
});
