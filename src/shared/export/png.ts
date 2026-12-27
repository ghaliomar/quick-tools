// PNG output: drawing on a canvas, encoding, and the pHYs chunk that records
// the resolution so the image prints at its intended size.

import { crc32 } from './crc32.ts';
import { DEFAULT_FONT, type Drawing, type DrawingGroup } from './drawing.ts';
import { circleSubpaths, same, strokeStyle, subpaths, type Subpath } from './paths.ts';

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PHYS = [0x70, 0x48, 0x59, 0x73]; // "pHYs"

export interface RasterOptions {
  /** Pixels per drawing unit. */
  scale: number;
  fontFamily?: string;
  /** The canvas to draw on. A new one is made when not given. */
  canvas?: HTMLCanvasElement;
}

/**
 * Whether every segment of a subpath is horizontal or vertical, and so is the
 * line back to its start when the subpath is closed (or `closing` is set, as
 * for fills, which close every subpath).
 */
function axisAligned(p: Subpath, closing = p.closed): boolean {
  let x = p.x;
  let y = p.y;
  for (const s of p.segments) {
    if (s.kind !== 'L' || !(same(s.x, x) || same(s.y, y))) return false;
    x = s.x;
    y = s.y;
  }
  return !closing || same(p.x, x) || same(p.y, y);
}

/** The canvas and the drawing it shows, for keeping lines at the drawing's edge inside. */
interface Frame {
  scale: number;
  /** Canvas size in pixels. */
  width: number;
  height: number;
  /** Drawing size in drawing units. */
  units: [width: number, height: number];
}

/**
 * The points of an axis-aligned subpath in pixels, moved so that a line of
 * whole-pixel width `w` covers whole pixels. A coordinate that places a line
 * (the x of a vertical line, the y of a horizontal one) goes to a pixel center
 * for an odd width and a pixel edge for an even one. When that coordinate is
 * inside the drawing, its edges included, the whole line width stays inside
 * the canvas, even where the canvas size was rounded down. A line end with
 * butt caps goes to a pixel edge.
 */
function snappedPoints(p: Subpath, w: number, cap: string, f: Frame): [number, number][] {
  const pts: [number, number][] = [
    [p.x, p.y],
    ...p.segments.map((s): [number, number] => [s.x, s.y]),
  ];
  const placesX = pts.map(() => false);
  const placesY = pts.map(() => false);
  const mark = (i: number, j: number) => {
    const a = pts[i];
    const b = pts[j];
    if (!a || !b) return;
    if (same(a[0], b[0]) && !same(a[1], b[1])) placesX[i] = placesX[j] = true;
    if (same(a[1], b[1]) && !same(a[0], b[0])) placesY[i] = placesY[j] = true;
  };
  for (let i = 1; i < pts.length; i++) mark(i - 1, i);
  if (p.closed) mark(pts.length - 1, 0);
  const center = (v: number, dim: number, units: number) => {
    const px = v * f.scale;
    const snapped = w % 2 ? Math.floor(px) + 0.5 : Math.round(px);
    const inside = (v >= 0 || same(v, 0)) && (v <= units || same(v, units));
    if (!inside || dim < w) return snapped;
    return Math.min(dim - w / 2, Math.max(w / 2, snapped));
  };
  const end = (v: number, dim: number, units: number) =>
    cap === 'butt' ? Math.round(v * f.scale) : center(v, dim, units);
  return pts.map(([x, y], i) => [
    (placesX[i] ? center : end)(x, f.width, f.units[0]),
    (placesY[i] ? center : end)(y, f.height, f.units[1]),
  ]);
}

/** Adds subpaths to the canvas path, at the scale and without snapping. */
function tracePath(g: CanvasRenderingContext2D, subs: readonly Subpath[], s: number): void {
  for (const p of subs) {
    g.moveTo(p.x * s, p.y * s);
    for (const seg of p.segments) {
      if (seg.kind === 'L') g.lineTo(seg.x * s, seg.y * s);
      else {
        const rad = Math.PI / 180;
        const a0 = seg.start * rad;
        g.arc(seg.cx * s, seg.cy * s, seg.r * s, a0, a0 + seg.sweep * rad, seg.sweep < 0);
      }
    }
    if (p.closed) g.closePath();
  }
}

/**
 * Draws one group. Line widths are at least one pixel, and a hairline (width
 * 0) is one pixel. A stroke group whose lines are all horizontal or vertical
 * gets a whole-pixel width and its points moved to keep the lines sharp. A
 * fill subpath made of horizontal and vertical lines has its corners rounded
 * to whole pixels, as rectangles do.
 */
function rasterGroup(g: CanvasRenderingContext2D, group: DrawingGroup, f: Frame): void {
  const s = f.scale;
  if (group.type === 'circles') {
    const circles = circleSubpaths(group.circles);
    if (!circles.length) return;
    g.fillStyle = group.color;
    g.beginPath();
    for (const c of circles) {
      const a = c.segments[0];
      if (a?.kind !== 'A') continue;
      g.moveTo((a.cx + a.r) * s, a.cy * s);
      g.arc(a.cx * s, a.cy * s, a.r * s, 0, 2 * Math.PI);
    }
    g.fill();
    return;
  }
  if (group.type === 'fill') {
    const subs = subpaths(group.path);
    if (!subs.length) return;
    g.fillStyle = group.color;
    g.beginPath();
    for (const p of subs) {
      if (axisAligned(p, true)) {
        g.moveTo(Math.round(p.x * s), Math.round(p.y * s));
        for (const seg of p.segments) g.lineTo(Math.round(seg.x * s), Math.round(seg.y * s));
        g.closePath();
      } else tracePath(g, [p], s);
    }
    g.fill();
    return;
  }
  const style = strokeStyle(group);
  const subs = subpaths(group.path);
  if (!subs.length) return;
  const snap = subs.every((p) => axisAligned(p));
  const px = Math.max(1, style.width * s);
  const lineWidth = snap ? Math.max(1, Math.round(px)) : px;
  g.strokeStyle = group.color;
  g.lineWidth = lineWidth;
  g.lineCap = style.cap;
  g.lineJoin = style.join;
  g.miterLimit = 4;
  g.setLineDash(style.dash.map((v) => v * s));
  g.lineDashOffset = style.dashOffset * s;
  g.beginPath();
  if (snap) {
    for (const p of subs) {
      snappedPoints(p, lineWidth, style.cap, f).forEach(([x, y], i) =>
        i ? g.lineTo(x, y) : g.moveTo(x, y),
      );
      if (p.closed) g.closePath();
    }
  } else tracePath(g, subs, s);
  g.stroke();
}

/**
 * Draws the drawing on a canvas `round(width * scale)` by `round(height *
 * scale)` pixels. Rectangle tops and heights are rounded to whole pixels so
 * that rows meet without seams.
 */
export function drawRaster(d: Drawing, options: RasterOptions): HTMLCanvasElement {
  const s = options.scale;
  const font = options.fontFamily ?? DEFAULT_FONT;
  const canvas = options.canvas ?? document.createElement('canvas');
  canvas.width = Math.round(d.width * s);
  canvas.height = Math.round(d.height * s);
  const g = canvas.getContext('2d');
  if (!g) throw new Error('Canvas drawing is not available');
  if (d.bg) {
    g.fillStyle = d.bg;
    g.fillRect(0, 0, canvas.width, canvas.height);
  }
  g.fillStyle = d.fg;
  for (const [x, y, w, h] of d.rects)
    g.fillRect(x * s, Math.round(y * s), w * s, Math.round(h * s));
  const groups = d.groups ?? [];
  const frame: Frame = {
    scale: s,
    width: canvas.width,
    height: canvas.height,
    units: [d.width, d.height],
  };
  for (const group of groups) rasterGroup(g, group, frame);
  if (groups.length && d.texts?.length) g.fillStyle = d.fg;
  for (const t of d.texts ?? []) {
    g.font = t.size * s + 'px ' + font;
    g.textAlign = t.anchor === 'middle' ? 'center' : t.anchor === 'end' ? 'right' : 'left';
    g.textBaseline = 'alphabetic';
    g.fillText(t.s, t.x * s, t.y * s);
  }
  return canvas;
}

/** Encodes a canvas as PNG. */
export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png');
  });
}

function isPngSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 33 && SIGNATURE.every((b, i) => bytes[i] === b);
}

/**
 * The PNG with a pHYs chunk for `dpi` right after IHDR. Any pHYs chunk already
 * there is removed, since a PNG may have only one.
 */
export function setPngDpi(png: Uint8Array, dpi: number): Uint8Array<ArrayBuffer> {
  if (!isPngSignature(png)) throw new Error('Not a PNG file');
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, 9);
  chunk.set(PHYS, 4);
  dv.setUint32(8, ppm);
  dv.setUint32(12, ppm);
  chunk[16] = 1; // unit: metre
  dv.setUint32(17, crc32(chunk.subarray(4, 17)));

  // Signature and IHDR (always the first chunk, 25 bytes) stay first.
  const parts: Uint8Array[] = [png.subarray(0, 33), chunk];
  const src = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let at = 33;
  let kept = 33;
  while (at + 12 <= png.length) {
    const next = at + 12 + src.getUint32(at);
    if (PHYS.every((b, i) => png[at + 4 + i] === b)) {
      parts.push(png.subarray(kept, at));
      kept = next;
    }
    at = next;
  }
  parts.push(png.subarray(Math.min(kept, png.length)));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

export interface PngInfo {
  width: number;
  height: number;
  /** Resolution from the pHYs chunk when its unit is the metre, otherwise null. */
  pixelsPerMetre: number | null;
  /** The same resolution in dots per inch (not rounded), or null. */
  dpi: number | null;
}

/** Size and resolution read from a PNG's IHDR and pHYs chunks. */
export function readPngInfo(png: Uint8Array): PngInfo {
  if (!isPngSignature(png)) throw new Error('Not a PNG file');
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const info: PngInfo = {
    width: dv.getUint32(16),
    height: dv.getUint32(20),
    pixelsPerMetre: null,
    dpi: null,
  };
  let at = 8;
  while (at + 12 <= png.length) {
    const length = dv.getUint32(at);
    if (PHYS.every((b, i) => png[at + 4 + i] === b) && length === 9 && png[at + 16] === 1) {
      info.pixelsPerMetre = dv.getUint32(at + 8);
      info.dpi = info.pixelsPerMetre * 0.0254;
      break;
    }
    at += 12 + length;
  }
  return info;
}

export interface PngOptions extends RasterOptions {
  /** Resolution to record in the file. No pHYs chunk is added when not given. */
  dpi?: number;
}

/** The drawing as a PNG blob. */
export async function drawingPng(d: Drawing, options: PngOptions): Promise<Blob> {
  const png = await canvasToPng(drawRaster(d, options));
  if (options.dpi === undefined) return png;
  const bytes = setPngDpi(new Uint8Array(await png.arrayBuffer()), options.dpi);
  return new Blob([bytes], { type: 'image/png' });
}
