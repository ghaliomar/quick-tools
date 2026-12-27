// The barcode as a drawing for the shared exporters, with the options that
// write the same files as the page did before the port.

import {
  drawingEps,
  drawingPdf,
  num,
  svgDocument,
  svgMarkup,
  type Drawing,
  type MeasureText,
  type PngOptions,
} from '../../shared/export/index.ts';
import { FORMATS } from './formats.ts';
import type { Layout } from './layout.ts';
import type { Encoded, Format } from './types.ts';

/** The producer and creator named in PDF and EPS files. */
export const PRODUCER = 'quick-tools Barcode Generator';

/** Points per millimetre. */
export const MM = 72 / 25.4;

/** A barcode ready to show and export. */
export interface Barcode {
  format: Format;
  enc: Encoded;
  lay: Layout;
  /** Bar width in mm. */
  x: number;
  fg: string;
  /** Background color, or null for transparent. */
  bg: string | null;
}

export function barcodeDrawing(lay: Layout, fg: string, bg: string | null): Drawing {
  return { width: lay.W, height: lay.H, rects: lay.rects, texts: lay.texts, fg, bg };
}

/** The accessible name of the SVG: format name and value, control characters as spaces. */
export function barcodeLabel(b: Barcode): string {
  // eslint-disable-next-line no-control-regex
  return FORMATS[b.format].name + ' barcode ' + b.enc.value.replace(/[\x00-\x1f\x7f]/g, ' ');
}

/** SVG markup for the preview, without a print size. */
export function previewSvg(b: Barcode): string {
  return svgMarkup(barcodeDrawing(b.lay, b.fg, b.bg), { label: barcodeLabel(b) });
}

/** The SVG file, with its width and height in mm. */
export function svgFile(b: Barcode): string {
  const mm = (units: number) => num(units * b.x) + 'mm';
  return svgDocument(
    svgMarkup(barcodeDrawing(b.lay, b.fg, b.bg), {
      width: mm(b.lay.W),
      height: mm(b.lay.H),
      label: barcodeLabel(b),
    }),
  );
}

/** Points per module. */
export function pointScale(x: number): number {
  return (x / 25.4) * 72;
}

/** A one-page PDF at the print size. Helvetica is always included, as before. */
export function pdfFile(b: Barcode, measure?: MeasureText): string {
  return drawingPdf(barcodeDrawing(b.lay, b.fg, b.bg), {
    producer: PRODUCER,
    helvetica: true,
    scale: pointScale(b.x),
    measure,
  });
}

export function epsFile(b: Barcode): string {
  return drawingEps(barcodeDrawing(b.lay, b.fg, b.bg), {
    creator: PRODUCER,
    scale: pointScale(b.x),
  });
}

/** Whole pixels per module at a resolution, at least 1. */
export function pxPerModule(x: number, dpi: number): number {
  return Math.max(1, Math.round((x / 25.4) * dpi));
}

export function pngOptions(x: number, dpi: number): Omit<PngOptions, 'canvas'> {
  return { scale: pxPerModule(x, dpi), dpi };
}

/** PNG size in pixels. */
export function pngSize(lay: Layout, x: number, dpi: number): { width: number; height: number } {
  const ppm = pxPerModule(x, dpi);
  return { width: Math.round(lay.W * ppm), height: Math.round(lay.H * ppm) };
}

/**
 * Browsers cannot draw canvases larger than this (Chrome and Firefox: 32,767 px
 * a side and about 268 million pixels), so the PNG export would fail.
 */
export function pngTooBig(size: { width: number; height: number }): boolean {
  return size.width > 32767 || size.height > 32767 || size.width * size.height > 268435456;
}

/** File name without extension: format, then the value (and add-on) in lowercase. */
export function baseName(b: Barcode | null): string {
  if (!b) return 'barcode';
  const slug = (b.enc.value + (b.enc.addon ? '-' + b.enc.addon.s : ''))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return 'barcode-' + b.format + (slug ? '-' + slug : '');
}

/** What Copy value puts on the clipboard: the value, then any add-on after a space. */
export function copyValue(enc: Encoded): string {
  return enc.value + (enc.addon ? ' ' + enc.addon.s : '');
}
