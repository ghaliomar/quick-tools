// Page geometry for Fill & sign: how a PDF page appears on screen (its visible box and its
// /Rotate), and the transforms between PDF user space and view units. View units are points at
// scale 1, measured from the top left corner of the page as displayed. The transform is the one
// pdf.js uses for its viewports, so positions on screen and in the saved file agree.

/** A rectangle as PDF writes it: [x0, y0, x1, y1]. */
export type Box = [number, number, number, number];
/** A transformation matrix [a, b, c, d, e, f]. */
export type Matrix = [number, number, number, number, number, number];

/** A rectangle in view units: top left corner, width and height. */
export interface ViewRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How a page is shown: its visible box in PDF user space and its rotation. */
export interface PageGeometry {
  view: Box;
  rotate: number;
}

export interface ViewTransform {
  /** PDF user space to view units. */
  m: Matrix;
  /** Size of the page as displayed, in view units. */
  width: number;
  height: number;
}

/** [x0, y0, x1, y1] with x0 <= x1 and y0 <= y1. */
export function normalizeBox(b: readonly number[]): Box {
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = b;
  return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
}

/**
 * The visible area of a page as pdf.js shows it: the CropBox clipped to the MediaBox. A page
 * without a MediaBox is US Letter, and a CropBox that leaves nothing visible is ignored.
 */
export function visibleBox(mediaBox: readonly number[] | null, cropBox: readonly number[] | null) {
  const mb = mediaBox ? normalizeBox(mediaBox) : ([0, 0, 612, 792] as Box);
  const cb = cropBox ? normalizeBox(cropBox) : mb;
  const v: Box = [
    Math.max(cb[0], mb[0]),
    Math.max(cb[1], mb[1]),
    Math.min(cb[2], mb[2]),
    Math.min(cb[3], mb[3]),
  ];
  return v[2] > v[0] && v[3] > v[1] ? v : mb;
}

/** /Rotate as pdf.js reads it: anything that is not a whole multiple of 90 counts as 0. */
export function normalizeRotation(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value % 90) return 0;
  return ((value % 360) + 360) % 360;
}

/** The transform pdf.js's PageViewport uses, from PDF user space to view units at `scale`. */
export function viewMatrix(view: Box, rotate: number, scale = 1): ViewTransform {
  const r = ((rotate % 360) + 360) % 360;
  const cx = (view[2] + view[0]) / 2;
  const cy = (view[3] + view[1]) / 2;
  const [a, b, c, d] =
    r === 90
      ? [0, 1, 1, 0]
      : r === 180
        ? [-1, 0, 0, 1]
        : r === 270
          ? [0, -1, -1, 0]
          : [1, 0, 0, -1];
  let ox: number, oy: number, width: number, height: number;
  if (a === 0) {
    ox = Math.abs(cy - view[1]) * scale;
    oy = Math.abs(cx - view[0]) * scale;
    width = Math.abs(view[3] - view[1]) * scale;
    height = Math.abs(view[2] - view[0]) * scale;
  } else {
    ox = Math.abs(cx - view[0]) * scale;
    oy = Math.abs(cy - view[1]) * scale;
    width = Math.abs(view[2] - view[0]) * scale;
    height = Math.abs(view[3] - view[1]) * scale;
  }
  return {
    m: [
      a * scale,
      b * scale,
      c * scale,
      d * scale,
      ox - a * scale * cx - c * scale * cy,
      oy - b * scale * cx - d * scale * cy,
    ],
    width,
    height,
  };
}

/** The view transform of a page at scale 1. */
export const pageTransform = (page: PageGeometry) => viewMatrix(page.view, page.rotate, 1);

export function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

export function invert(m: Matrix): Matrix {
  const det = m[0] * m[3] - m[1] * m[2];
  return [
    m[3] / det,
    -m[1] / det,
    -m[2] / det,
    m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det,
    (m[1] * m[4] - m[0] * m[5]) / det,
  ];
}

/** A PDF rectangle in view units. */
export function pdfRectToView(m: Matrix, r: Box): ViewRect {
  const p = apply(m, r[0], r[1]);
  const q = apply(m, r[2], r[3]);
  return {
    x: Math.min(p[0], q[0]),
    y: Math.min(p[1], q[1]),
    w: Math.abs(q[0] - p[0]),
    h: Math.abs(q[1] - p[1]),
  };
}

/** Where to draw something so that it looks upright in the view rectangle `r`. */
export interface Drawing {
  /** The corner that appears at the bottom left, in PDF user space. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Angle in degrees of the edge that appears to run left to right. */
  rotate: number;
}

export function viewRectToDrawing(m: Matrix, r: ViewRect): Drawing {
  const inv = invert(m);
  const p0 = apply(inv, r.x, r.y + r.h);
  const p1 = apply(inv, r.x + r.w, r.y + r.h);
  const p2 = apply(inv, r.x, r.y);
  const angle = Math.round((Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) * 180) / Math.PI);
  return {
    x: p0[0],
    y: p0[1],
    width: Math.hypot(p1[0] - p0[0], p1[1] - p0[1]),
    height: Math.hypot(p2[0] - p0[0], p2[1] - p0[1]),
    rotate: ((angle % 360) + 360) % 360,
  };
}

/** The PDF point that appears at (x, y) in the view. */
export function viewPointToPdf(m: Matrix, x: number, y: number): [number, number] {
  return apply(invert(m), x, y);
}

/** True when two view rectangles overlap. */
export function overlaps(a: ViewRect, b: ViewRect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
