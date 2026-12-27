import { describe, expect, it } from 'vitest';
import {
  normalizeRotation,
  overlaps,
  pdfRectToView,
  viewMatrix,
  viewPointToPdf,
  viewRectToDrawing,
  visibleBox,
  type Box,
} from './geometry';

const A4: Box = [0, 0, 595.28, 841.89];
const close = (got: number[], want: number[]) =>
  got.forEach((v, i) => expect(v).toBeCloseTo(want[i] as number, 6));

describe('visibleBox', () => {
  it('is the CropBox clipped to the MediaBox', () => {
    expect(visibleBox([0, 0, 600, 800], [100, 150, 500, 650])).toEqual([100, 150, 500, 650]);
    expect(visibleBox([0, 0, 600, 800], [-50, 700, 900, 1000])).toEqual([0, 700, 600, 800]);
    expect(visibleBox([600, 800, 0, 0], null)).toEqual([0, 0, 600, 800]);
  });
  it('falls back to the MediaBox, and to US Letter without one', () => {
    expect(visibleBox([0, 0, 600, 800], [700, 900, 800, 1000])).toEqual([0, 0, 600, 800]);
    expect(visibleBox(null, null)).toEqual([0, 0, 612, 792]);
  });
});

describe('normalizeRotation', () => {
  it('reads /Rotate as pdf.js does', () => {
    expect(normalizeRotation(90)).toBe(90);
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(450)).toBe(90);
    expect(normalizeRotation(45)).toBe(0);
    expect(normalizeRotation('90')).toBe(0);
  });
});

describe('view transforms', () => {
  // A 20 x 10 view rectangle at (30, 40) from the top left, and where it is on the page,
  // worked out by hand for each rotation of an A4 page and for a cropped page.
  const r = { x: 30, y: 40, w: 20, h: 10 };
  const cases: [string, Box, number, number[], number, number[]][] = [
    ['upright', A4, 0, [30, 841.89 - 50, 20, 10], 0, [595.28, 841.89]],
    ['turned 90', A4, 90, [40, 30, 10, 20], 90, [841.89, 595.28]],
    ['turned 180', A4, 180, [595.28 - 50, 40, 20, 10], 180, [595.28, 841.89]],
    ['turned 270', A4, 270, [595.28 - 50, 841.89 - 50, 10, 20], 270, [841.89, 595.28]],
    ['cropped', [100, 150, 500, 650], 0, [130, 650 - 50, 20, 10], 0, [400, 500]],
  ];
  for (const [name, view, rotate, box, angle, size] of cases) {
    it(name, () => {
      const t = viewMatrix(view, rotate);
      close([t.width, t.height], size);
      const d = viewRectToDrawing(t.m, r);
      // The bounding box of the drawn rectangle in PDF space.
      const rad = (d.rotate * Math.PI) / 180;
      const corners = [
        [0, 0],
        [d.width, 0],
        [0, d.height],
        [d.width, d.height],
      ].map(([u = 0, v = 0]) => [
        d.x + u * Math.cos(rad) - v * Math.sin(rad),
        d.y + u * Math.sin(rad) + v * Math.cos(rad),
      ]);
      const xs = corners.map((p) => p[0] as number);
      const ys = corners.map((p) => p[1] as number);
      close(
        [
          Math.min(...xs),
          Math.min(...ys),
          Math.max(...xs) - Math.min(...xs),
          Math.max(...ys) - Math.min(...ys),
        ],
        box,
      );
      expect(d.rotate).toBe(angle);
      // And back: the PDF box shows where the view rectangle is.
      const [bx = 0, by = 0, bw = 0, bh = 0] = box;
      const back = pdfRectToView(t.m, [bx, by, bx + bw, by + bh]);
      close([back.x, back.y, back.w, back.h], [r.x, r.y, r.w, r.h]);
    });
  }
  it('scales', () => {
    const t = viewMatrix(A4, 0, 2);
    close([t.width, t.height], [595.28 * 2, 841.89 * 2]);
    close(viewPointToPdf(t.m, 20, 40), [10, 841.89 - 20]);
  });
});

describe('overlaps', () => {
  it('needs a shared area', () => {
    const a = { x: 0, y: 0, w: 10, h: 10 };
    expect(overlaps(a, { x: 9, y: 9, w: 5, h: 5 })).toBe(true);
    expect(overlaps(a, { x: 10, y: 0, w: 5, h: 5 })).toBe(false);
  });
});
