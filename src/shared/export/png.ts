// PNG output: drawing on a canvas, encoding, and the pHYs chunk that records
// the resolution so the image prints at its intended size.

import { crc32 } from './crc32.ts';
import { DEFAULT_FONT, type Drawing } from './drawing.ts';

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
