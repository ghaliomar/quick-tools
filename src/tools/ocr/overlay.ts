// Where a text-only page from Tesseract goes on an original PDF page. Tesseract read an image
// of the page as pdf.js shows it: the CropBox (clipped to the MediaBox), turned by the page's
// /Rotate and by any turn auto-rotate added. Its text-only page has the size of that image, so
// drawing it over the original page means scaling it to the visible box and turning it back
// into the page's own coordinates.

/** A transformation matrix [a b c d e f], as PDF's cm operator takes it. */
export type Matrix = [number, number, number, number, number, number];

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Turn = 0 | 90 | 180 | 270;

/** An angle in degrees as a clockwise quarter turn. Angles between quarters count as 0. */
export function quarterTurn(degrees: number): Turn {
  if (!Number.isFinite(degrees) || degrees % 90) return 0;
  return (((degrees % 360) + 360) % 360) as Turn;
}

/** `m` applied first, then `n`. */
export function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4],
    m[4] * n[1] + m[5] * n[3] + n[5],
  ];
}

/** The point (x, y) after `m`. */
export function applyMatrix(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** The part of the page that viewers show: the CropBox clipped to the MediaBox, as pdf.js does. */
export function visibleBox(media: Box, crop: Box): Box {
  const x0 = Math.max(
    Math.min(media.x, media.x + media.width),
    Math.min(crop.x, crop.x + crop.width),
  );
  const y0 = Math.max(
    Math.min(media.y, media.y + media.height),
    Math.min(crop.y, crop.y + crop.height),
  );
  const x1 = Math.min(
    Math.max(media.x, media.x + media.width),
    Math.max(crop.x, crop.x + crop.width),
  );
  const y1 = Math.min(
    Math.max(media.y, media.y + media.height),
    Math.max(crop.y, crop.y + crop.height),
  );
  // A CropBox outside the MediaBox is ignored, as pdf.js ignores it.
  if (x1 <= x0 || y1 <= y0) return normalizeBox(media);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

function normalizeBox(b: Box): Box {
  return {
    x: Math.min(b.x, b.x + b.width),
    y: Math.min(b.y, b.y + b.height),
    width: Math.abs(b.width),
    height: Math.abs(b.height),
  };
}

/**
 * From the shown page (origin at its lower left, y up, after turning `turn` clockwise) to the
 * page's own coordinates.
 */
function shownToPage(box: Box, turn: Turn): Matrix {
  const { x, y, width: w, height: h } = box;
  switch (turn) {
    case 90:
      return [0, 1, -1, 0, x + w, y];
    case 180:
      return [-1, 0, 0, -1, x + w, y + h];
    case 270:
      return [0, -1, 1, 0, x, y + h];
    default:
      return [1, 0, 0, 1, x, y];
  }
}

/**
 * The matrix that draws a text-only page of `text` size over the visible `box` of a page shown
 * turned `turn` degrees clockwise (its /Rotate plus any auto-rotate turn).
 */
export function overlayMatrix(
  text: { width: number; height: number },
  box: Box,
  turn: Turn,
): Matrix {
  const sideways = turn === 90 || turn === 270;
  const shownWidth = sideways ? box.height : box.width;
  const shownHeight = sideways ? box.width : box.height;
  const scale: Matrix = [shownWidth / text.width, 0, 0, shownHeight / text.height, 0, 0];
  return multiply(scale, shownToPage(box, turn));
}
