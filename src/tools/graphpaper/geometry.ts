// The lines, arcs, dots and numbers of each paper type, in millimetres with
// y pointing down. Everything is clipped to the grid area here, by geometry.

import type { DrawingText } from '../../shared/export/drawing.ts';
import { circleInBox, clipLine, type Box, type Seg } from './clip.ts';
import { lineSpacingOf, marginsOf, type Settings } from './settings.ts';
import { formatLength, MM_PER_IN, MM_PER_PT, pageSize } from './units.ts';

/** An arc: center, radius, and start and end angles in degrees (clockwise on the page). */
export type Arc = readonly [cx: number, cy: number, r: number, start: number, end: number];

export interface Sheet {
  /** Page size in millimetres. */
  width: number;
  height: number;
  /** Page size in PDF points. */
  pt: [number, number];
  /** The area inside the margins. */
  area: Box;
  /** The area the paper's lines fill; inside `area`, smaller with whole cells only. */
  grid: Box;
  minor: Seg[];
  major: Seg[];
  /** Axis lines and tick marks, drawn twice as heavy as major lines. */
  axis: Seg[];
  /** Rectangles drawn as closed paths in the major style, so their corners meet cleanly. */
  frames: Box[];
  minorArcs: Arc[];
  majorArcs: Arc[];
  /** Dot centers. */
  dots: [number, number][];
  texts: DrawingText[];
  /** The line under the preview, such as "38 by 55 cells of 5 mm". */
  summary: string;
  /** A problem that stops the page being drawn, such as margins that leave no room. */
  error?: string;
  /** Something worth knowing that does not stop the page, such as staves that do not fit. */
  warning?: string;
}

/** The most lines, dots or hexagon sides one page may hold. */
export const MAX_ITEMS = 50_000;

const EPS = 1e-7;

/** Whole cells of `size` that fit in `length`. */
export function cellsIn(length: number, size: number): number {
  return Math.max(0, Math.floor(length / size + EPS));
}

/**
 * The grid box for cells of `w` by `h` inside `area`. With whole cells only, it
 * holds whole cells and is centered; otherwise it is the area itself.
 */
export function fitBox(area: Box, w: number, h: number, whole: boolean): Box {
  if (!whole) return { ...area };
  const cols = cellsIn(area.x1 - area.x0, w);
  const rows = cellsIn(area.y1 - area.y0, h);
  const dx = (area.x1 - area.x0 - cols * w) / 2;
  const dy = (area.y1 - area.y0 - rows * h) / 2;
  return { x0: area.x0 + dx, y0: area.y0 + dy, x1: area.x1 - dx, y1: area.y1 - dy };
}

/** Positions from `start` to `end` every `step`, both ends included when they fall on a step. */
export function steps(start: number, end: number, step: number): number[] {
  const out: number[] = [];
  const n = cellsIn(end - start, step);
  for (let i = 0; i <= n; i++) out.push(start + i * step);
  return out;
}

function emptySheet(s: Settings): Sheet {
  const { mm, pt } = pageSize(s.page, s.orientation, [s.width, s.height]);
  const [top, right, bottom, left] = marginsOf(s);
  const area = { x0: left, y0: top, x1: mm[0] - right, y1: mm[1] - bottom };
  return {
    width: mm[0],
    height: mm[1],
    pt,
    area,
    grid: { ...area },
    minor: [],
    major: [],
    axis: [],
    frames: [],
    minorArcs: [],
    majorArcs: [],
    dots: [],
    texts: [],
    summary: '',
  };
}

const len = (mm: number, s: Settings) => formatLength(mm, s.units);
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/**
 * Grid lines for cells of `size` in `box`, with every `major`-th line heavier.
 * Heavier lines are counted from the line at `from` (columns from the left,
 * rows from the top), so that they can line up with an origin.
 */
function squareGrid(
  sheet: Sheet,
  box: Box,
  size: number,
  major: number,
  whole: boolean,
  from: readonly [col: number, row: number] = [0, 0],
): void {
  const xs = steps(box.x0, box.x1, size);
  const ys = steps(box.y0, box.y1, size);
  const add = (i: number, start: number, line: Seg, last: boolean) => {
    if (whole && (i === 0 || last)) return; // drawn as the frame
    (major > 0 && (i - start) % major === 0 ? sheet.major : sheet.minor).push(line);
  };
  xs.forEach((x, i) => add(i, from[0], [x, box.y0, x, box.y1], i === xs.length - 1));
  ys.forEach((y, i) => add(i, from[1], [box.x0, y, box.x1, y], i === ys.length - 1));
  if (whole) sheet.frames.push(box);
}

function grid(sheet: Sheet, s: Settings): void {
  const size = s.gridSpacing;
  const box = fitBox(sheet.area, size, size, s.wholeCells);
  sheet.grid = box;
  squareGrid(sheet, box, size, s.gridMajor, s.wholeCells);
  const cols = cellsIn(box.x1 - box.x0, size);
  const rows = cellsIn(box.y1 - box.y0, size);
  sheet.summary = `${cols} by ${plural(rows, 'cell')} of ${len(size, s)}`;
}

function dots(sheet: Sheet, s: Settings): void {
  const size = s.dotSpacing;
  const box = fitBox(sheet.area, size, size, s.wholeCells);
  sheet.grid = box;
  const xs = steps(box.x0, box.x1, size);
  const ys = steps(box.y0, box.y1, size);
  for (const y of ys) for (const x of xs) sheet.dots.push([x, y]);
  sheet.summary = `${xs.length} by ${plural(ys.length, 'dot')}, ${len(size, s)} apart`;
}

/** A key for a line that is the same whichever way round it is given. */
function segKey(a: Seg): string {
  const r = (v: number) => Math.round(v * 1e4);
  const p = `${r(a[0])},${r(a[1])}`;
  const q = `${r(a[2])},${r(a[3])}`;
  return p < q ? p + ' ' + q : q + ' ' + p;
}

/**
 * The sides of flat-topped hexagons of side `a` in `box`, each side once. With
 * whole cells only, just the whole hexagons that fit, centered; otherwise the
 * tiling starts at the top left and is clipped at the box.
 */
export function flatHexSides(box: Box, a: number, whole: boolean): { sides: Seg[]; count: string } {
  const h = Math.sqrt(3) * a; // height of one hexagon
  const w = box.x1 - box.x0;
  const ht = box.y1 - box.y0;
  let cols: number;
  let rows: number;
  let x0 = box.x0;
  let y0 = box.y0;
  let first = 0;
  if (whole) {
    cols = Math.max(0, Math.floor((w - 0.5 * a) / (1.5 * a) + EPS));
    rows = Math.max(0, Math.floor((cols > 1 ? ht - h / 2 : ht) / h + EPS));
    const usedW = cols ? 1.5 * a * cols + 0.5 * a : 0;
    const usedH = rows ? h * rows + (cols > 1 ? h / 2 : 0) : 0;
    x0 += (w - usedW) / 2;
    y0 += (ht - usedH) / 2;
  } else {
    first = -1;
    cols = Math.ceil(w / (1.5 * a)) + 2;
    rows = Math.ceil(ht / h) + 2;
  }
  const sides = new Map<string, Seg>();
  for (let i = first; i < cols; i++) {
    for (let j = first; j < rows; j++) {
      const cx = x0 + a + 1.5 * a * i;
      const cy = y0 + h / 2 + h * j + (Math.abs(i) % 2 ? h / 2 : 0);
      const pts: [number, number][] = [];
      for (let k = 0; k < 6; k++) {
        const t = (Math.PI / 3) * k;
        pts.push([cx + a * Math.cos(t), cy + a * Math.sin(t)]);
      }
      for (let k = 0; k < 6; k++) {
        const p = pts[k];
        const q = pts[(k + 1) % 6];
        if (!p || !q) continue;
        const side = whole ? ([p[0], p[1], q[0], q[1]] as const) : clipLine([...p, ...q], box);
        if (!side) continue;
        const key = segKey(side);
        if (!sides.has(key)) sides.set(key, side);
      }
    }
  }
  const count = whole ? `${cols} by ${plural(rows, 'hexagon')}` : '';
  return { sides: [...sides.values()], count };
}

const transpose = (b: Box): Box => ({ x0: b.y0, y0: b.x0, x1: b.y1, y1: b.x1 });

function hex(sheet: Sheet, s: Settings): void {
  const a = s.hexSide;
  const pointy = s.hexTop === 'pointy';
  // Pointy-topped hexagons are flat-topped ones mirrored across the diagonal.
  const box = pointy ? transpose(sheet.area) : sheet.area;
  const estimate = (((box.x1 - box.x0) * (box.y1 - box.y0)) / (2.6 * a * a)) * 3;
  if (estimate > MAX_ITEMS) {
    sheet.error = tooMany(estimate, 'hexagon sides');
    return;
  }
  const { sides, count } = flatHexSides(box, a, s.wholeCells);
  if (!sides.length) {
    sheet.error = 'The spacing is larger than the space inside the margins.';
    return;
  }
  sheet.minor = pointy ? sides.map(([x1, y1, x2, y2]) => [y1, x1, y2, x2] as const) : sides;
  sheet.summary = count
    ? `${count} with ${len(a, s)} sides`
    : `Hexagons with ${len(a, s)} sides, cut at the margins`;
}

function tooMany(n: number, what: string): string {
  return `This spacing needs about ${Math.round(n).toLocaleString('en')} ${what} on one page. The limit is ${MAX_ITEMS.toLocaleString('en')}.`;
}

/**
 * Isometric lines in `box` for triangles of side `size` with one side
 * vertical: vertical lines and lines at 30 and 150 degrees through the same
 * corners, clipped at the box.
 */
export function isoLines(box: Box, size: number): Seg[] {
  const colW = (size * Math.sqrt(3)) / 2;
  const w = box.x1 - box.x0;
  const lines: Seg[] = [];
  for (const x of steps(box.x0, box.x1, colW)) lines.push([x, box.y0, x, box.y1]);
  const rise = w / Math.sqrt(3); // how far a slanted line climbs across the box
  const kMin = Math.floor(-rise / size) - 1;
  const kMax = Math.ceil((box.y1 - box.y0 + rise) / size) + 1;
  for (let k = kMin; k <= kMax; k++) {
    const y = box.y0 + k * size;
    for (const line of [
      [box.x0, y, box.x1, y + rise],
      [box.x0, y, box.x1, y - rise],
    ] as const) {
      const c = clipLine(line, box);
      if (c) lines.push(c);
    }
  }
  return lines;
}

/** Corners of the isometric triangles in `box`. */
export function isoDots(box: Box, size: number): [number, number][] {
  const colW = (size * Math.sqrt(3)) / 2;
  const out: [number, number][] = [];
  steps(box.x0, box.x1, colW).forEach((x, i) => {
    const start = box.y0 + (i % 2 ? size / 2 : 0);
    for (const y of steps(start, box.y1, size)) out.push([x, y]);
  });
  return out;
}

function iso(sheet: Sheet, s: Settings): void {
  const size = s.isoSpacing;
  const colW = (size * Math.sqrt(3)) / 2;
  const box = fitBox(sheet.area, colW, size, s.wholeCells);
  sheet.grid = box;
  if (s.isoStyle === 'dots') sheet.dots = isoDots(box, size);
  else sheet.minor = isoLines(box, size);
  const cols = cellsIn(box.x1 - box.x0, colW);
  sheet.summary = `${plural(cols, 'column')} of triangles with ${len(size, s)} sides`;
}

function axes(sheet: Sheet, s: Settings): void {
  const size = s.axesSpacing;
  const box = fitBox(sheet.area, size, size, s.wholeCells);
  sheet.grid = box;
  const cols = cellsIn(box.x1 - box.x0, size);
  const rows = cellsIn(box.y1 - box.y0, size);
  const ox = s.originCentered ? Math.floor(cols / 2) : Math.min(s.originX, cols);
  const oy = s.originCentered ? Math.floor(rows / 2) : Math.min(s.originY, rows);
  // Heavier lines are counted from the axes, so the axes fall on them.
  squareGrid(sheet, box, size, s.axesMajor, s.wholeCells, [ox, rows - oy]);
  // Rows count up from the last whole row line, so the axes are on grid lines.
  const ax = box.x0 + ox * size;
  const ay = box.y0 + (rows - oy) * size;
  sheet.axis.push([box.x0, ay, box.x1, ay], [ax, box.y0, ax, box.y1]);
  const tick = size / 4;
  for (let i = 0; i <= cols; i++) {
    const x = box.x0 + i * size;
    if (i !== ox) sheet.axis.push([x, ay - tick, x, ay + tick]);
  }
  for (let j = 0; j <= rows; j++) {
    const y = box.y0 + (rows - j) * size;
    if (j !== oy) sheet.axis.push([ax - tick, y, ax + tick, y]);
  }
  if (s.numbers) {
    const size2 = Math.min(3, Math.max(1.5, size * 0.5));
    const every = s.numberEvery;
    // Numbers go below the x axis and left of the y axis, or across when there is no room.
    const below = ay + tick + size2 * 0.9 <= sheet.area.y1;
    const left = ax - tick - size2 * 1.6 >= sheet.area.x0;
    const ny = below ? ay + tick + size2 * 0.85 : ay - tick - size2 * 0.25;
    // Numbers at the ends of an axis would stick out past the grid, so they are left out.
    for (let i = 1; i < cols; i++) {
      const v = i - ox;
      if (v === 0 || v % every !== 0) continue;
      sheet.texts.push({
        s: String(v),
        x: box.x0 + i * size,
        y: ny,
        size: size2,
        anchor: 'middle',
      });
    }
    const nx = left ? ax - tick - size2 * 0.3 : ax + tick + size2 * 0.3;
    for (let j = 1; j < rows; j++) {
      const v = j - oy;
      if (v === 0 || v % every !== 0) continue;
      const y = box.y0 + (rows - j) * size + size2 * 0.35;
      sheet.texts.push({ s: String(v), x: nx, y, size: size2, anchor: left ? 'end' : 'start' });
    }
    sheet.texts.push({ s: '0', x: nx, y: ny, size: size2, anchor: left ? 'end' : 'start' });
  }
  sheet.summary = `${cols} by ${plural(rows, 'cell')} of ${len(size, s)}, origin ${ox} across and ${oy} up`;
}

function lined(sheet: Sheet, s: Settings): void {
  const size = lineSpacingOf(s);
  const area = sheet.area;
  // With whole cells only, the lines are centered from top to bottom.
  const height = area.y1 - area.y0;
  const dy = s.wholeCells ? (height - cellsIn(height, size) * size) / 2 : 0;
  const box = { ...area, y0: area.y0 + dy, y1: area.y1 - dy };
  sheet.grid = box;
  const ys = steps(box.y0, box.y1, size);
  for (const y of ys) sheet.minor.push([box.x0, y, box.x1, y]);
  const mx = box.x0 + s.marginLineAt;
  if (s.marginLine && mx < box.x1 - EPS) sheet.major.push([mx, box.y0, mx, box.y1]);
  sheet.summary = `${plural(ys.length, 'line')}, ${len(size, s)} apart`;
}

function cornell(sheet: Sheet, s: Settings): void {
  const size = s.cornellSpacing;
  const box = sheet.area;
  const split = box.y1 - s.summaryHeight;
  if (split <= box.y0 + EPS) {
    sheet.error = 'The summary area is taller than the space inside the margins.';
    return;
  }
  const cueX = box.x0 + s.cueWidth;
  let count = 0;
  for (const y of steps(box.y0, split, size)) {
    if (y < split - EPS) {
      sheet.minor.push([box.x0, y, box.x1, y]);
      count++;
    }
  }
  for (const y of steps(split + size, box.y1, size)) {
    sheet.minor.push([box.x0, y, box.x1, y]);
    count++;
  }
  sheet.major.push([box.x0, split, box.x1, split]);
  if (cueX > box.x0 + EPS && cueX < box.x1 - EPS) sheet.major.push([cueX, box.y0, cueX, split]);
  sheet.summary = `${plural(count, 'line')} ${len(size, s)} apart, cue column ${len(s.cueWidth, s)}, summary ${len(s.summaryHeight, s)}`;
}

function eng(sheet: Sheet, s: Settings): void {
  const size = MM_PER_IN / s.engCells;
  const area = sheet.area;
  const header = s.engHeader;
  const below = { ...area, y0: area.y0 + header };
  if (below.y1 - below.y0 < size) {
    sheet.error = 'The header strip leaves no room for the grid.';
    return;
  }
  let box: Box;
  if (s.wholeCells) {
    // The header and the grid are centered together.
    box = fitBox(below, size, size, true);
    const shift = (box.y0 - below.y0) / 2 + (box.y1 - below.y1) / 2;
    box = { ...box, y0: box.y0 - shift, y1: box.y1 - shift };
  } else box = below;
  sheet.grid = box;
  squareGrid(sheet, box, size, s.engCells, s.wholeCells);
  if (header > EPS) sheet.frames.push({ x0: box.x0, y0: box.y0 - header, x1: box.x1, y1: box.y0 });
  const cols = cellsIn(box.x1 - box.x0, size);
  const rows = cellsIn(box.y1 - box.y0, size);
  sheet.summary = `${cols} by ${plural(rows, 'cell')}, ${s.engCells} per inch`;
}

function music(sheet: Sheet, s: Settings): void {
  const box = sheet.area;
  const h = s.staffHeight;
  const gap = s.staffGap;
  const fit = Math.max(0, Math.floor((box.y1 - box.y0 + gap) / (h + gap) + EPS));
  const n = s.staves === null ? fit : Math.min(s.staves, fit);
  if (s.staves !== null && s.staves > fit) {
    sheet.warning = `Only ${plural(fit, 'staff', 'staves')} of this size fit on the page.`;
  }
  const block = n * h + Math.max(0, n - 1) * gap;
  const top = box.y0 + (box.y1 - box.y0 - block) / 2;
  for (let i = 0; i < n; i++) {
    const y0 = top + i * (h + gap);
    for (let k = 0; k < 5; k++)
      sheet.major.push([box.x0, y0 + (k * h) / 4, box.x1, y0 + (k * h) / 4]);
  }
  sheet.summary = `${plural(n, 'staff', 'staves')}, ${len(h, s)} high, ${len(gap, s)} apart`;
}

function polar(sheet: Sheet, s: Settings): void {
  const box = sheet.area;
  const cx = (box.x0 + box.x1) / 2;
  const cy = (box.y0 + box.y1) / 2;
  const r = s.ringSpacing;
  const maxR = Math.hypot(box.x1 - cx, box.y1 - cy);
  const rings = Math.ceil(maxR / r - EPS);
  for (let k = 1; k <= rings; k++) {
    const arcs = circleInBox(cx, cy, k * r, box);
    const target = s.ringMajor > 0 && k % s.ringMajor === 0 ? sheet.majorArcs : sheet.minorArcs;
    for (const [a, b] of arcs) target.push([cx, cy, k * r, a, b]);
  }
  for (let i = 0; i * s.spokeAngle < 360 - EPS; i++) {
    const deg = i * s.spokeAngle;
    const right = Math.abs(deg / 90 - Math.round(deg / 90)) < 1e-9;
    const t = (deg * Math.PI) / 180;
    const c = Math.cos(t);
    const sn = Math.sin(t);
    // Spokes other than the four axes start at the first ring, so they do not crowd the center.
    const r0 = right ? 0 : r;
    const line = clipLine([cx + r0 * c, cy + r0 * sn, cx + maxR * c, cy + maxR * sn], box);
    if (line) (right ? sheet.major : sheet.minor).push(line);
  }
  sheet.summary = `Rings ${len(r, s)} apart, spokes every ${s.spokeAngle}°`;
}

/** Positions from 0 to 1 of the lines on a log axis of `decades`: log10(k) for k = 1 to 9 in each, and the end. */
export function logPositions(decades: number): { at: number; major: boolean }[] {
  const out: { at: number; major: boolean }[] = [];
  for (let d = 0; d < decades; d++) {
    for (let k = 1; k <= 9; k++) out.push({ at: (d + Math.log10(k)) / decades, major: k === 1 });
  }
  out.push({ at: 1, major: true });
  return out;
}

/** Positions of a linear axis with `n` divisions; the ends and every fifth line are major. */
export function linearPositions(n: number): { at: number; major: boolean }[] {
  const out: { at: number; major: boolean }[] = [];
  for (let i = 0; i <= n; i++) out.push({ at: i / n, major: i === 0 || i === n || i % 5 === 0 });
  return out;
}

function log(sheet: Sheet, s: Settings): void {
  const box = sheet.area;
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  const xs = s.logX ? logPositions(s.logX) : linearPositions(s.logLinear);
  const ys = s.logY ? logPositions(s.logY) : linearPositions(s.logLinear);
  for (const { at, major } of xs) {
    const x = box.x0 + at * w;
    (major ? sheet.major : sheet.minor).push([x, box.y0, x, box.y1]);
  }
  // Values grow upward.
  for (const { at, major } of ys) {
    const y = box.y1 - at * h;
    (major ? sheet.major : sheet.minor).push([box.x0, y, box.x1, y]);
  }
  const axis = (d: number) => (d ? plural(d, 'decade') : plural(s.logLinear, 'linear division'));
  sheet.summary = `${axis(s.logX)} across, ${axis(s.logY)} up`;
}

const BUILDERS: Readonly<Record<Settings['type'], (sheet: Sheet, s: Settings) => void>> = {
  grid,
  dots,
  hex,
  iso,
  axes,
  lined,
  cornell,
  eng,
  music,
  polar,
  log,
};

/** Rough count of dots or lines, checked before drawing so a tiny spacing cannot stall the page. */
function estimate(s: Settings, area: Box): number {
  const w = area.x1 - area.x0;
  const h = area.y1 - area.y0;
  switch (s.type) {
    case 'dots':
      return (w / s.dotSpacing + 1) * (h / s.dotSpacing + 1);
    case 'iso':
      return s.isoStyle === 'dots'
        ? (w * h) / ((s.isoSpacing * s.isoSpacing * Math.sqrt(3)) / 2)
        : (3 * (w + h)) / s.isoSpacing;
    case 'polar':
      return (Math.hypot(w, h) / s.ringSpacing) * 4 + 360 / s.spokeAngle;
    default:
      return 0;
  }
}

/** The whole page for the settings. */
export function buildSheet(s: Settings): Sheet {
  const sheet = emptySheet(s);
  const { area } = sheet;
  if (area.x1 - area.x0 < 5 || area.y1 - area.y0 < 5) {
    sheet.error = 'The margins leave no room on the page.';
    return sheet;
  }
  const n = estimate(s, area);
  if (n > MAX_ITEMS) {
    sheet.error = tooMany(n, s.type === 'polar' ? 'arcs and lines' : 'dots or lines');
    return sheet;
  }
  BUILDERS[s.type](sheet, s);
  const g = sheet.grid;
  if (!sheet.error && (g.x1 - g.x0 < EPS || g.y1 - g.y0 < EPS)) {
    sheet.error = 'The spacing is larger than the space inside the margins.';
  }
  return sheet;
}

/** Points to millimetres, for line weights and dot sizes. */
export function ptToMm(pt: number): number {
  return pt * MM_PER_PT;
}
