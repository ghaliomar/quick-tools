import { describe, expect, it } from 'vitest';
import type { StrokeGroup } from './drawing.ts';
import {
  arcBeziers,
  evenDash,
  arcPoint,
  circleSubpaths,
  cosDeg,
  PDF_PATH_OPS,
  psPath,
  sinDeg,
  strokeStyle,
  subpaths,
} from './paths.ts';

/** The largest distance from the circle, as a fraction of r, over Bézier curves for an arc. */
function maxRadialError(sweep: number, start = 0): number {
  let max = 0;
  let [px, py] = arcPoint(0, 0, 1, start);
  for (const [x1, y1, x2, y2, x3, y3] of arcBeziers(0, 0, 1, start, sweep)) {
    for (let i = 0; i <= 2000; i++) {
      const t = i / 2000;
      const u = 1 - t;
      const x = u * u * u * px + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3;
      const y = u * u * u * py + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3;
      max = Math.max(max, Math.abs(Math.hypot(x, y) - 1));
    }
    [px, py] = [x3, y3];
  }
  return max;
}

describe('cosDeg and sinDeg', () => {
  it('are exact at multiples of 90 degrees, negative angles included', () => {
    expect([0, 90, 180, 270, 360, -90, 450].map(cosDeg)).toEqual([1, 0, -1, 0, 1, 0, 0]);
    expect([0, 90, 180, 270, 360, -90, 450].map(sinDeg)).toEqual([0, 1, 0, -1, 0, -1, 1]);
    expect(cosDeg(60)).toBeCloseTo(0.5, 15);
    expect(sinDeg(30)).toBeCloseTo(0.5, 15);
  });
});

describe('subpaths', () => {
  it('splits a path at each move', () => {
    expect(
      subpaths([
        ['M', 0, 0],
        ['L', 5, 0],
        ['M', 0, 1],
        ['L', 5, 1],
      ]),
    ).toEqual([
      { x: 0, y: 0, segments: [{ kind: 'L', x: 5, y: 0 }], closed: false },
      { x: 0, y: 1, segments: [{ kind: 'L', x: 5, y: 1 }], closed: false },
    ]);
  });

  it('drops zero-length segments and subpaths that do not move', () => {
    expect(
      subpaths([
        ['M', 1, 1],
        ['L', 1, 1],
        ['Z'],
        ['M', 2, 2],
        ['M', 0, 0],
        ['L', 0.00001, 0],
        ['L', 3, 0],
        ['L', 3, 0],
        ['A', 9, 9, 0, 0, 90],
        ['A', 9, 9, 2, 10, 10],
      ]),
    ).toEqual([
      {
        x: 0,
        y: 0,
        segments: [
          { kind: 'L', x: 3, y: 0 },
          { kind: 'L', x: 9, y: 9 },
          { kind: 'L', x: 9 + 2 * cosDeg(10), y: 9 + 2 * sinDeg(10) },
        ],
        closed: false,
      },
    ]);
    // A starting point and its line, both under 0.00005 apart, write the same numbers.
    expect(
      subpaths([
        ['M', 1, 1],
        ['L', 1.00004, 1],
      ]),
    ).toEqual([]);
    expect(subpaths([['A', 0, 0, 1, 0, 0.000001]])).toEqual([]);
  });

  it('continues from the start of a closed subpath, as PDF and SVG do', () => {
    expect(subpaths([['M', 0, 0], ['L', 4, 0], ['L', 4, 4], ['Z'], ['L', 0, 4]])).toEqual([
      {
        x: 0,
        y: 0,
        segments: [
          { kind: 'L', x: 4, y: 0 },
          { kind: 'L', x: 4, y: 4 },
        ],
        closed: true,
      },
      { x: 0, y: 0, segments: [{ kind: 'L', x: 0, y: 4 }], closed: false },
    ]);
  });

  it('treats a line with no current point as a move', () => {
    expect(
      subpaths([
        ['L', 2, 3],
        ['L', 4, 3],
      ]),
    ).toEqual([{ x: 2, y: 3, segments: [{ kind: 'L', x: 4, y: 3 }], closed: false }]);
  });

  it('starts an arc at its first point, or joins it to the current point with a line', () => {
    expect(subpaths([['A', 5, 5, 2, 0, 90]])).toEqual([
      {
        x: 7,
        y: 5,
        segments: [{ kind: 'A', x: 5, y: 7, cx: 5, cy: 5, r: 2, start: 0, sweep: 90 }],
        closed: false,
      },
    ]);
    expect(
      subpaths([
        ['M', 0, 5],
        ['A', 5, 5, 2, 180, 90],
      ])[0]?.segments,
    ).toEqual([
      { kind: 'L', x: 3, y: 5 },
      { kind: 'A', x: 5, y: 7, cx: 5, cy: 5, r: 2, start: 180, sweep: -90 },
    ]);
  });

  it('limits an arc to one full turn in either direction', () => {
    const [full] = subpaths([['A', 0, 0, 1, 30, 1000]]);
    expect(full?.segments[0]).toMatchObject({ kind: 'A', start: 30, sweep: 360 });
    const [back] = subpaths([['A', 0, 0, 1, 0, -720]]);
    expect(back?.segments[0]).toMatchObject({ kind: 'A', sweep: -360, x: 1, y: 0 });
  });

  it('refuses numbers that are not finite and negative radii', () => {
    expect(() => subpaths([['M', NaN, 0]])).toThrow(RangeError);
    expect(() =>
      subpaths([
        ['M', 0, 0],
        ['L', Infinity, 0],
      ]),
    ).toThrow(RangeError);
    expect(() => subpaths([['A', 0, 0, -1, 0, 90]])).toThrow('radius');
  });
});

describe('strokeStyle', () => {
  const group: StrokeGroup = { type: 'stroke', color: '#000000', width: 0.5, path: [] };

  it('fills in butt caps, miter joins and a solid line', () => {
    expect(strokeStyle(group)).toEqual({
      width: 0.5,
      dash: [],
      dashOffset: 0,
      cap: 'butt',
      join: 'miter',
    });
    expect(
      strokeStyle({ ...group, dash: [0, 0], dashOffset: 3, cap: 'round', join: 'bevel' }),
    ).toEqual({ width: 0.5, dash: [], dashOffset: 0, cap: 'round', join: 'bevel' });
    expect(strokeStyle({ ...group, dash: [0, 2] }).dash).toEqual([0, 2]);
  });

  it('brings the dash offset into one cycle of the pattern', () => {
    const offset = (dash: number[], dashOffset: number) =>
      strokeStyle({ ...group, dash, dashOffset }).dashOffset;
    expect(offset([2, 1], 1.5)).toBe(1.5);
    expect(offset([2, 1], 4)).toBe(1);
    expect(offset([2, 1], -1)).toBe(2);
    // A list of odd length repeats, so its cycle is twice its sum.
    expect(offset([3], 5)).toBe(5);
    expect(offset([3], 7)).toBe(1);
  });

  it('refuses a dashed hairline', () => {
    expect(() => strokeStyle({ ...group, width: 0, dash: [1, 1] })).toThrow('hairline');
    expect(strokeStyle({ ...group, width: 0, dash: [0, 0] }).dash).toEqual([]);
    expect(strokeStyle({ ...group, width: 0 }).width).toBe(0);
  });

  it('refuses negative or non-finite widths and dash lengths', () => {
    expect(() => strokeStyle({ ...group, width: -1 })).toThrow('width');
    expect(() => strokeStyle({ ...group, width: NaN })).toThrow(RangeError);
    expect(() => strokeStyle({ ...group, dash: [1, -1] })).toThrow('Dash');
    expect(() => strokeStyle({ ...group, dash: [1, Infinity] })).toThrow(RangeError);
    expect(() => strokeStyle({ ...group, dash: [1, 1], dashOffset: NaN })).toThrow(RangeError);
  });
});

describe('arcBeziers', () => {
  it('uses one curve per 90 degrees or less, ending exactly on the arc', () => {
    expect(arcBeziers(0, 0, 1, 0, 90)).toHaveLength(1);
    expect(arcBeziers(0, 0, 1, 0, 90.5)).toHaveLength(2);
    expect(arcBeziers(0, 0, 1, 0, -270)).toHaveLength(3);
    expect(arcBeziers(0, 0, 1, 0, 360)).toHaveLength(4);
    const quarter = arcBeziers(5, 5, 2, 0, 90)[0];
    const k = (4 / 3) * Math.tan(Math.PI / 8) * 2;
    expect(quarter).toEqual([7, 5 + k, 5 + k, 7, 5, 7]);
    const back = arcBeziers(5, 5, 2, 90, -90)[0];
    expect(back).toEqual([5 + k, 7, 7, 5 + k, 7, 5]);
  });

  it('stays within 0.000273 r of the circle', () => {
    expect(maxRadialError(90)).toBeLessThan(0.000273);
    expect(maxRadialError(90)).toBeGreaterThan(0.00027);
    expect(maxRadialError(360, 17)).toBeLessThan(0.000273);
    expect(maxRadialError(-200, 45)).toBeLessThan(0.000273);
    expect(maxRadialError(45)).toBeLessThan(0.0000043);
  });
});

describe('circleSubpaths and psPath', () => {
  it('skip circles without area and write full circles as four curves', () => {
    const subs = circleSubpaths([
      [2, 8, 0.5],
      [3, 8, 0],
      [4, 8, -1],
    ]);
    expect(subs).toHaveLength(1);
    expect(psPath(subs, 10, PDF_PATH_OPS)).toBe(
      '2.5 2 m\n' +
        '2.5 1.7239 2.2761 1.5 2 1.5 c\n' +
        '1.7239 1.5 1.5 1.7239 1.5 2 c\n' +
        '1.5 2.2761 1.7239 2.5 2 2.5 c\n' +
        '2.2761 2.5 2.5 2.2761 2.5 2 c\n' +
        'h\n',
    );
    expect(() => circleSubpaths([[0, NaN, 1]])).toThrow(RangeError);
  });
});

describe('evenDash', () => {
  it('doubles an odd list and leaves an even list as it is', () => {
    expect(evenDash([2])).toEqual([2, 2]);
    expect(evenDash([2, 1, 0.5])).toEqual([2, 1, 0.5, 2, 1, 0.5]);
    expect(evenDash([2, 1])).toEqual([2, 1]);
    expect(evenDash([])).toEqual([]);
  });
});
