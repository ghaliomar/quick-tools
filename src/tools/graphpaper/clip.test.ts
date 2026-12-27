import { describe, expect, it } from 'vitest';
import { circleInBox, clipLine, clipSegment, type Box } from './clip';

const box: Box = { x0: 0, y0: 0, x1: 10, y1: 10 };

const close = (a: readonly number[] | null, b: readonly number[]) => {
  expect(a).not.toBeNull();
  a?.forEach((v, i) => expect(v).toBeCloseTo(b[i] ?? NaN, 9));
};

describe('clipSegment (Liang-Barsky)', () => {
  it('keeps a line inside the box as it is', () => {
    expect(clipSegment([1, 2, 8, 9], box)).toEqual([1, 2, 8, 9]);
  });

  it('drops a line outside the box', () => {
    expect(clipSegment([11, 0, 20, 10], box)).toBeNull();
    expect(clipSegment([-5, 12, 15, 30], box)).toBeNull();
    // Outside, though its extension crosses the box.
    expect(clipSegment([12, 12, 20, 20], box)).toBeNull();
  });

  it('cuts a line that crosses the box at both edges', () => {
    close(clipSegment([-5, 5, 15, 5], box), [0, 5, 10, 5]);
    close(clipSegment([-5, -5, 15, 15], box), [0, 0, 10, 10]);
    close(clipSegment([5, -10, 5, 20], box), [5, 0, 5, 10]);
  });

  it('cuts a line that leaves the box on one side', () => {
    close(clipSegment([5, 5, 5, 25], box), [5, 5, 5, 10]);
    close(clipSegment([2, 2, 22, 12], box), [2, 2, 10, 6]);
  });

  it('keeps a line on an edge', () => {
    close(clipSegment([-3, 0, 13, 0], box), [0, 0, 10, 0]);
  });

  it('returns a point for a line that touches a corner, which clipLine drops', () => {
    close(clipSegment([-5, 5, 5, -5], box), [0, 0, 0, 0]);
    expect(clipLine([-5, 5, 5, -5], box)).toBeNull();
    expect(clipLine([20, -10, 10, 0], box)).toBeNull();
  });
});

describe('circleInBox', () => {
  it('gives the whole circle when it is inside', () => {
    expect(circleInBox(5, 5, 3, box)).toEqual([[0, 360]]);
    // Touching the edges from inside.
    expect(circleInBox(5, 5, 5, box)).toEqual([[0, 360]]);
  });

  it('gives nothing for a circle outside or around the box', () => {
    expect(circleInBox(30, 30, 3, box)).toEqual([]);
    expect(circleInBox(5, 5, 20, box)).toEqual([]);
  });

  it('keeps the four corner arcs of a circle that crosses every edge', () => {
    const arcs = circleInBox(5, 5, 6, box);
    const cut = (Math.acos(5 / 6) * 180) / Math.PI;
    expect(arcs).toHaveLength(4);
    arcs.forEach(([a, b], i) => {
      expect(a).toBeCloseTo(90 * i + cut, 9);
      expect(b).toBeCloseTo(90 * i + 90 - cut, 9);
    });
  });

  it('joins the two halves of an arc across angle 0', () => {
    // Centered left of the box: only the part around angle 0 is inside, from
    // the top edge to the bottom edge.
    const arcs = circleInBox(-2, 5, 6, box);
    const half = (Math.atan2(5, Math.sqrt(11)) * 180) / Math.PI;
    expect(arcs).toHaveLength(1);
    expect(arcs[0]?.[0]).toBeCloseTo(-half, 9);
    expect(arcs[0]?.[1]).toBeCloseTo(half, 9);
  });

  it('keeps the quarter of a circle centered on a corner', () => {
    const arcs = circleInBox(0, 0, 4, box);
    expect(arcs).toHaveLength(1);
    expect(arcs[0]?.[0]).toBeCloseTo(0, 9);
    expect(arcs[0]?.[1]).toBeCloseTo(90, 9);
  });

  it('keeps arc ends on the box edges', () => {
    const b: Box = { x0: 10, y0: 10, x1: 200, y1: 287 };
    for (const r of [50, 100, 120, 150, 170]) {
      const arcs = circleInBox(105, 148.5, r, b);
      if (r === 50) expect(arcs).toEqual([[0, 360]]);
      if (r === 170) expect(arcs).toEqual([]);
      for (const [a, z] of r === 50 ? [] : arcs) {
        for (const t of [a, z]) {
          const x = 105 + r * Math.cos((t * Math.PI) / 180);
          const y = 148.5 + r * Math.sin((t * Math.PI) / 180);
          const onEdge =
            Math.abs(x - b.x0) < 1e-6 ||
            Math.abs(x - b.x1) < 1e-6 ||
            Math.abs(y - b.y0) < 1e-6 ||
            Math.abs(y - b.y1) < 1e-6;
          expect(onEdge).toBe(true);
        }
      }
    }
  });
});
