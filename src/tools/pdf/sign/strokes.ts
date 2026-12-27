// Drawn signatures: strokes kept as points, drawn as smooth curves, and pictures cropped to what
// was drawn. Uploaded signatures can have their paper-white background made transparent.

export interface Point {
  x: number;
  y: number;
  /** Pen pressure from 0 to 1; 0.5 for mice and fingers. */
  p: number;
}

export interface Stroke {
  width: number;
  points: Point[];
}

/**
 * Strokes are kept in the size the pad had when the first stroke was drawn (refW by refH) and
 * drawn scaled to fit, so turning a phone or resizing the window never crops them.
 */
export function padFit(width: number, height: number, refW: number, refH: number): number {
  if (!refW || !refH) return 1;
  return Math.min(width / refW, height / refH);
}

/** Pressure for a pointer event: a pen's own, otherwise 0.5. */
export const pressureOf = (pointerType: string, pressure: number) =>
  pointerType === 'pen' && pressure ? pressure : 0.5;

/** A new stroke's width, in pad units at the reference size. */
export const strokeWidth = (pointerType: string, fit: number) =>
  (pointerType === 'pen' ? 2.6 : 2.4) / fit;

/** Adds a point unless it is less than one screen pixel from the last one. */
export function addPoint(stroke: Stroke, point: Point, fit: number): boolean {
  const last = stroke.points[stroke.points.length - 1];
  if (last && Math.hypot(point.x - last.x, point.y - last.y) * fit < 1) return false;
  stroke.points.push(point);
  return true;
}

/** One piece of a stroke: a quadratic curve, or a dot for a stroke of one point. */
export type Segment =
  | { dot: [number, number]; radius: number }
  | {
      from: [number, number];
      control: [number, number];
      to: [number, number];
      /** Ends with a straight line to the last point. */
      end?: [number, number];
      width: number;
    };

/** The pieces of a stroke: curves through the midpoints between samples, wider under pressure. */
export function segments(stroke: Stroke): Segment[] {
  const pts = stroke.points;
  const first = pts[0];
  if (!first) return [];
  if (pts.length === 1) return [{ dot: [first.x, first.y], radius: stroke.width / 2 }];
  const out: Segment[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1] as Point;
    const b = pts[i] as Point;
    const prev = pts[i - 2] ?? a;
    out.push({
      from: [(prev.x + a.x) / 2, (prev.y + a.y) / 2],
      control: [a.x, a.y],
      to: [(a.x + b.x) / 2, (a.y + b.y) / 2],
      end: i === pts.length - 1 ? [b.x, b.y] : undefined,
      width: stroke.width * (0.55 + 0.9 * ((a.p + b.p) / 2)),
    });
  }
  return out;
}

/** Draws strokes on a 2D context at `scale`, in `ink`. */
export function drawStrokes(
  g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  strokes: readonly Stroke[],
  scale: number,
  ink: string,
): void {
  g.clearRect(0, 0, g.canvas.width, g.canvas.height);
  g.strokeStyle = ink;
  g.fillStyle = ink;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const stroke of strokes)
    for (const s of segments(stroke)) {
      g.beginPath();
      if ('dot' in s) {
        g.arc(s.dot[0] * scale, s.dot[1] * scale, s.radius * scale, 0, Math.PI * 2);
        g.fill();
        continue;
      }
      g.lineWidth = s.width * scale;
      g.moveTo(s.from[0] * scale, s.from[1] * scale);
      g.quadraticCurveTo(
        s.control[0] * scale,
        s.control[1] * scale,
        s.to[0] * scale,
        s.to[1] * scale,
      );
      if (s.end) g.lineTo(s.end[0] * scale, s.end[1] * scale);
      g.stroke();
    }
}

/**
 * The box of the pixels with alpha above `threshold`, grown by `pad` and kept inside the
 * image, as [x0, y0, x1, y1] (inclusive). Null when nothing is drawn.
 */
export function alphaBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  pad: number,
  threshold = 8,
): [number, number, number, number] | null {
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if ((data[(y * width + x) * 4 + 3] ?? 0) > threshold) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  if (x1 < 0) return null;
  return [
    Math.max(0, x0 - pad),
    Math.max(0, y0 - pad),
    Math.min(width - 1, x1 + pad),
    Math.min(height - 1, y1 + pad),
  ];
}

/**
 * Makes paper white transparent, in place: pixels at least as light as 235 (of 255) vanish,
 * and those between 190 and 235 fade, so ink keeps smooth edges.
 */
export function knockOutWhite(px: Uint8ClampedArray): void {
  for (let i = 0; i < px.length; i += 4) {
    const l = ((px[i] ?? 0) + (px[i + 1] ?? 0) + (px[i + 2] ?? 0)) / 3;
    if (l >= 235) px[i + 3] = 0;
    else if (l > 190) px[i + 3] = Math.round(((px[i + 3] ?? 0) * (235 - l)) / 45);
  }
}
