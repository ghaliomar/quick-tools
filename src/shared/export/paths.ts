// Stroke groups and circle groups made ready for the writers: paths split into
// subpaths without zero-length parts, stroke settings checked, and circular
// arcs as cubic Bézier curves for PDF and PostScript.

import type { Circle, PathCommand, StrokeGroup } from './drawing.ts';
import { num } from './number.ts';

/** A straight line or a circular arc, ending at x, y. Angles are in degrees. */
export type Segment =
  | { kind: 'L'; x: number; y: number }
  | {
      kind: 'A';
      x: number;
      y: number;
      cx: number;
      cy: number;
      r: number;
      start: number;
      sweep: number;
    };

/** A subpath: a start point and at least one segment. */
export interface Subpath {
  x: number;
  y: number;
  segments: Segment[];
  closed: boolean;
}

/** Two coordinates that the writers would write the same (`num` keeps 4 decimals). */
export function same(a: number, b: number): boolean {
  return Math.round(a * 10000) === Math.round(b * 10000);
}

function finite(...values: number[]): void {
  for (const v of values) {
    if (!Number.isFinite(v)) throw new RangeError('Drawing numbers must be finite, not ' + v);
  }
}

/** Cosine of an angle in degrees, exact at multiples of 90. */
export function cosDeg(a: number): number {
  const m = ((a % 360) + 360) % 360;
  if (m === 90 || m === 270) return 0;
  if (m === 0) return 1;
  if (m === 180) return -1;
  return Math.cos((a * Math.PI) / 180);
}

/** Sine of an angle in degrees, exact at multiples of 90. */
export function sinDeg(a: number): number {
  const m = ((a % 360) + 360) % 360;
  if (m === 0 || m === 180) return 0;
  if (m === 90) return 1;
  if (m === 270) return -1;
  return Math.sin((a * Math.PI) / 180);
}

/** The point at angle `a` (degrees) on a circle, with y pointing down. */
export function arcPoint(cx: number, cy: number, r: number, a: number): [number, number] {
  return [cx + r * cosDeg(a), cy + r * sinDeg(a)];
}

/**
 * Splits a path into subpaths. Zero-length lines and arcs are dropped, and so
 * are subpaths left with no segments. Throws a RangeError for a number that is
 * not finite or a negative radius.
 */
export function subpaths(path: readonly PathCommand[]): Subpath[] {
  const out: Subpath[] = [];
  let cur: Subpath | null = null;
  let x = 0;
  let y = 0;
  let hasPoint = false;

  const finish = () => {
    if (cur?.segments.length) out.push(cur);
    cur = null;
  };
  const begin = (px: number, py: number): Subpath => {
    finish();
    const sub: Subpath = { x: px, y: py, segments: [], closed: false };
    cur = sub;
    x = px;
    y = py;
    hasPoint = true;
    return sub;
  };
  // The open subpath, started at the current point after a close.
  const open = (): Subpath => cur ?? begin(x, y);
  const lineTo = (px: number, py: number) => {
    const sub = open();
    if (same(px, x) && same(py, y)) return;
    sub.segments.push({ kind: 'L', x: px, y: py });
    x = px;
    y = py;
  };

  for (const c of path) {
    switch (c[0]) {
      case 'M':
        finite(c[1], c[2]);
        begin(c[1], c[2]);
        break;
      case 'L':
        finite(c[1], c[2]);
        if (hasPoint) lineTo(c[1], c[2]);
        else begin(c[1], c[2]);
        break;
      case 'A': {
        const [, cx, cy, r, start, end] = c;
        finite(cx, cy, r, start, end);
        if (r < 0) throw new RangeError('An arc radius must not be negative');
        const sweep = Math.max(-360, Math.min(360, end - start));
        const [sx, sy] = arcPoint(cx, cy, r, start);
        if (hasPoint) lineTo(sx, sy);
        else begin(sx, sy);
        const [ex, ey] = arcPoint(cx, cy, r, start + sweep);
        const sub = open();
        // An arc too short to change the written numbers is a zero-length segment.
        if (r > 0 && sweep !== 0 && !(Math.abs(sweep) < 180 && same(ex, sx) && same(ey, sy))) {
          sub.segments.push({ kind: 'A', x: ex, y: ey, cx, cy, r, start, sweep });
          x = ex;
          y = ey;
        }
        break;
      }
      case 'Z':
        if (cur) {
          const sub: Subpath = cur;
          sub.closed = true;
          x = sub.x;
          y = sub.y;
          finish();
        }
        break;
    }
  }
  finish();
  return out;
}

/** A stroke group's settings, checked. */
export interface StrokeStyle {
  width: number;
  /** Dash and gap lengths; empty for a solid line. */
  dash: number[];
  /** Where the pattern starts, from 0 up to one full cycle of the pattern; 0 for a solid line. */
  dashOffset: number;
  cap: 'butt' | 'round' | 'square';
  join: 'miter' | 'round' | 'bevel';
}

/**
 * The settings of a stroke group with defaults filled in. The dash offset is
 * brought into one cycle of the pattern (twice the list for a list of odd
 * length), so every format gets the same number from 0 up. Throws a
 * RangeError for bad values, and for a dashed hairline: SVG would measure its
 * dashes in CSS pixels instead of drawing units.
 */
export function strokeStyle(g: StrokeGroup): StrokeStyle {
  finite(g.width, g.dashOffset ?? 0, ...(g.dash ?? []));
  if (g.width < 0) throw new RangeError('A line width must not be negative');
  if (g.dash?.some((v) => v < 0)) throw new RangeError('Dash lengths must not be negative');
  const dash = g.dash?.some((v) => v > 0) ? [...g.dash] : [];
  if (g.width === 0 && dash.length) throw new RangeError('A hairline (width 0) cannot be dashed');
  let dashOffset = 0;
  if (dash.length) {
    const cycle = dash.reduce((a, b) => a + b, 0) * (dash.length % 2 ? 2 : 1);
    dashOffset = (((g.dashOffset ?? 0) % cycle) + cycle) % cycle;
  }
  return { width: g.width, dash, dashOffset, cap: g.cap ?? 'butt', join: g.join ?? 'miter' };
}

/** Index of a line cap or join in PDF and PostScript (`J`, `j`, `setlinecap`, `setlinejoin`). */
export function capIndex(cap: StrokeStyle['cap']): number {
  return cap === 'butt' ? 0 : cap === 'round' ? 1 : 2;
}

export function joinIndex(join: StrokeStyle['join']): number {
  return join === 'miter' ? 0 : join === 'round' ? 1 : 2;
}

/** The circles worth drawing (radius above 0) as closed full-circle subpaths. */
export function circleSubpaths(circles: readonly Circle[]): Subpath[] {
  const out: Subpath[] = [];
  for (const [cx, cy, r] of circles) {
    finite(cx, cy, r);
    if (r <= 0) continue;
    out.push({
      x: cx + r,
      y: cy,
      segments: [{ kind: 'A', x: cx + r, y: cy, cx, cy, r, start: 0, sweep: 360 }],
      closed: true,
    });
  }
  return out;
}

/** The six numbers of one cubic Bézier curve: two control points and the end point. */
export type Bezier = [x1: number, y1: number, x2: number, y2: number, x3: number, y3: number];

/**
 * A circular arc as cubic Bézier curves, split into equal parts of at most 90
 * degrees. Each part uses control points at distance (4/3) tan(θ/4) r along the
 * tangents, which puts its ends and midpoint on the circle. For a 90 degree
 * part the curve stays within 0.000273 r of the circle (0.03 mm on a 100 mm
 * radius), and parts of smaller angle are closer.
 */
export function arcBeziers(
  cx: number,
  cy: number,
  r: number,
  start: number,
  sweep: number,
): Bezier[] {
  const n = Math.max(1, Math.ceil(Math.abs(sweep) / 90 - 1e-9));
  const step = sweep / n;
  const k = (4 / 3) * Math.tan((step * Math.PI) / 720) * r;
  const out: Bezier[] = [];
  for (let i = 0; i < n; i++) {
    const a = start + i * step;
    const b = i === n - 1 ? start + sweep : a + step;
    const [x0, y0] = arcPoint(cx, cy, r, a);
    const [x3, y3] = arcPoint(cx, cy, r, b);
    out.push([
      x0 - k * sinDeg(a),
      y0 + k * cosDeg(a),
      x3 + k * sinDeg(b),
      y3 - k * cosDeg(b),
      x3,
      y3,
    ]);
  }
  return out;
}

/** Operator names for path construction in PDF or PostScript. */
export interface PathOperators {
  move: string;
  line: string;
  curve: string;
  close: string;
}

export const PDF_PATH_OPS: PathOperators = { move: 'm', line: 'l', curve: 'c', close: 'h' };
export const PS_PATH_OPS: PathOperators = {
  move: 'moveto',
  line: 'lineto',
  curve: 'curveto',
  close: 'closepath',
};

/**
 * Subpaths as PDF or PostScript path construction, one operator per line, with
 * y flipped for a drawing of the given height. Arcs become Bézier curves.
 */
export function psPath(subs: readonly Subpath[], height: number, ops: PathOperators): string {
  let out = '';
  const pt = (x: number, y: number) => num(x) + ' ' + num(height - y);
  for (const p of subs) {
    out += pt(p.x, p.y) + ' ' + ops.move + '\n';
    for (const s of p.segments) {
      if (s.kind === 'L') {
        out += pt(s.x, s.y) + ' ' + ops.line + '\n';
        continue;
      }
      for (const [x1, y1, x2, y2, x3, y3] of arcBeziers(s.cx, s.cy, s.r, s.start, s.sweep)) {
        out += pt(x1, y1) + ' ' + pt(x2, y2) + ' ' + pt(x3, y3) + ' ' + ops.curve + '\n';
      }
    }
    if (p.closed) out += ops.close + '\n';
  }
  return out;
}

/**
 * A dash list with an even number of entries. PDF and PostScript repeat an
 * odd list twice, so writing it doubled draws the same lines, and some
 * renderers (poppler) get the on and off parity wrong for odd lists with an
 * offset.
 */
export function evenDash(dash: readonly number[]): readonly number[] {
  return dash.length % 2 ? [...dash, ...dash] : dash;
}
