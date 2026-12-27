// Clipping by geometry, so that the files hold only what is drawn and need no
// clipping paths: Liang-Barsky for straight lines, and the parts of a circle
// that fall inside a rectangle.

/** A rectangle by its edges, in millimetres with y pointing down. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A straight line from x1, y1 to x2, y2. */
export type Seg = readonly [x1: number, y1: number, x2: number, y2: number];

const EPS = 1e-9;

/**
 * The part of a line inside a box (edges included), or null when none of it
 * is. A line that only touches a corner comes back with no length.
 */
export function clipSegment(s: Seg, box: Box): Seg | null {
  const [x1, y1, x2, y2] = s;
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  // For each edge: p is the direction across the edge, q the distance inside it.
  const edges: [number, number][] = [
    [-dx, x1 - box.x0],
    [dx, box.x1 - x1],
    [-dy, y1 - box.y0],
    [dy, box.y1 - y1],
  ];
  for (const [p, q] of edges) {
    if (Math.abs(p) < EPS) {
      if (q < -EPS) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1 + EPS) return null;
      if (t > t0) t0 = t;
    } else {
      if (t < t0 - EPS) return null;
      if (t < t1) t1 = t;
    }
  }
  if (t0 > t1) t1 = t0;
  return [x1 + t0 * dx, y1 + t0 * dy, x1 + t1 * dx, y1 + t1 * dy];
}

/** Like `clipSegment`, but also drops what is left with (almost) no length. */
export function clipLine(s: Seg, box: Box, minLength = 1e-6): Seg | null {
  const c = clipSegment(s, box);
  if (!c) return null;
  return Math.hypot(c[2] - c[0], c[3] - c[1]) < minLength ? null : c;
}

/** Whether a point is inside a box, edges included. */
export function inBox(x: number, y: number, box: Box, eps = 1e-7): boolean {
  return x >= box.x0 - eps && x <= box.x1 + eps && y >= box.y0 - eps && y <= box.y1 + eps;
}

/**
 * The arcs of a circle inside a box, as [start, end] angles in degrees with
 * start < end, angle 0 along +x and angles growing toward +y (clockwise on the
 * page). An arc across angle 0 starts below 0. A circle wholly inside gives [[0, 360]]; one wholly outside gives [].
 */
export function circleInBox(cx: number, cy: number, r: number, box: Box): [number, number][] {
  if (r <= 0) return [];
  const deg = 180 / Math.PI;
  const angles: number[] = [];
  // Where the circle crosses each edge line, kept when the point is on the edge.
  for (const x of [box.x0, box.x1]) {
    const d = x - cx;
    if (Math.abs(d) > r) continue;
    const h = Math.sqrt(r * r - d * d);
    for (const y of [cy - h, cy + h]) {
      if (y >= box.y0 - EPS && y <= box.y1 + EPS) angles.push(Math.atan2(y - cy, d) * deg);
    }
  }
  for (const y of [box.y0, box.y1]) {
    const d = y - cy;
    if (Math.abs(d) > r) continue;
    const h = Math.sqrt(r * r - d * d);
    for (const x of [cx - h, cx + h]) {
      if (x >= box.x0 - EPS && x <= box.x1 + EPS) angles.push(Math.atan2(d, x - cx) * deg);
    }
  }
  const inside = (a: number) =>
    inBox(cx + r * Math.cos(a / deg), cy + r * Math.sin(a / deg), box, 1e-9);
  const sorted = [...new Set(angles.map((a) => ((a % 360) + 360) % 360))].sort((a, b) => a - b);
  // Angles that differ by rounding only count once.
  const cuts = sorted.filter((a, i) => i === 0 || a - (sorted[i - 1] ?? 0) > 1e-9);
  if (cuts.length > 1 && 360 - (cuts.at(-1) ?? 0) + (cuts[0] ?? 0) < 1e-9) cuts.pop();
  if (cuts.length < 2)
    return inside(cuts[0] ?? 0) && inside((cuts[0] ?? 0) + 180) ? [[0, 360]] : [];
  const arcs: [number, number][] = [];
  for (let i = 0; i < cuts.length; i++) {
    const a = cuts[i] ?? 0;
    const b = i + 1 < cuts.length ? (cuts[i + 1] ?? 0) : (cuts[0] ?? 0) + 360;
    if (inside((a + b) / 2)) arcs.push([a, b]);
  }
  // Join arcs that meet, such as the two halves of an arc across angle 0.
  const joined: [number, number][] = [];
  for (const arc of arcs) {
    const last = joined.at(-1);
    if (last && Math.abs(last[1] - arc[0]) < 1e-9) last[1] = arc[1];
    else joined.push([arc[0], arc[1]]);
  }
  const first = joined[0];
  const last = joined.at(-1);
  if (first && last && joined.length > 1 && Math.abs(last[1] - 360 - first[0]) < 1e-9) {
    joined.pop();
    first[0] = last[0] - 360;
  }
  // Arcs that start in the lower half of the turn are given from below 0 instead.
  return joined.map(([a, b]) => (a >= 180 && b > 360 ? [a - 360, b - 360] : [a, b]));
}
