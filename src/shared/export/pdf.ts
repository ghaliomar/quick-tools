// Small vector PDF files written by hand: one content stream per page, with
// Helvetica available as /F1 when a page has text.

import {
  canvasTextMeasure,
  type Drawing,
  type DrawingGroup,
  type MeasureText,
  psString,
} from './drawing.ts';
import { num, rgbTriple } from './number.ts';
import {
  capIndex,
  circleSubpaths,
  evenDash,
  joinIndex,
  PDF_PATH_OPS,
  psPath,
  strokeStyle,
  subpaths,
} from './paths.ts';

// Measures text when no measure function is passed; made on first use.
let defaultMeasure: MeasureText | null = null;

/**
 * PDF operators for one group, or '' when it draws nothing. A stroke group sets
 * every stroke setting it uses (`RG`, `w`, `J`, `j`, `M`, `d`), so nothing
 * carries over from earlier content; circle and fill groups set `rg`.
 */
export function pdfGroupOps(g: DrawingGroup, height: number): string {
  if (g.type === 'circles') {
    const circles = circleSubpaths(g.circles);
    if (!circles.length) return '';
    return rgbTriple(g.color) + ' rg\n' + psPath(circles, height, PDF_PATH_OPS) + 'f\n';
  }
  if (g.type === 'fill') {
    const subs = subpaths(g.path);
    if (!subs.length) return '';
    return rgbTriple(g.color) + ' rg\n' + psPath(subs, height, PDF_PATH_OPS) + 'f\n';
  }
  const style = strokeStyle(g);
  const subs = subpaths(g.path);
  if (!subs.length) return '';
  return (
    rgbTriple(g.color) +
    ' RG ' +
    num(style.width) +
    ' w ' +
    capIndex(style.cap) +
    ' J ' +
    joinIndex(style.join) +
    ' j 4 M [' +
    evenDash(style.dash).map(num).join(' ') +
    '] ' +
    num(style.dashOffset) +
    ' d\n' +
    psPath(subs, height, PDF_PATH_OPS) +
    'S\n'
  );
}

/**
 * PDF drawing operators for a drawing in its own units with y up (the caller
 * scales and places it with `cm`). Text is placed with widths from `measure`,
 * which defaults to measuring with one shared canvas.
 */
export function pdfDrawingOps(d: Drawing, measure?: MeasureText): string {
  let body = '';
  if (d.bg) body += rgbTriple(d.bg) + ' rg\n0 0 ' + num(d.width) + ' ' + num(d.height) + ' re f\n';
  const groups = d.groups ?? [];
  if (d.rects.length || !groups.length) {
    body += rgbTriple(d.fg) + ' rg\n';
    for (const [x, y, w, h] of d.rects) {
      body += num(x) + ' ' + num(d.height - y - h) + ' ' + num(w) + ' ' + num(h) + ' re\n';
    }
    body += 'f\n';
  }
  for (const g of groups) body += pdfGroupOps(g, d.height);
  const texts = d.texts ?? [];
  if (texts.length) {
    const width = measure ?? (defaultMeasure ??= canvasTextMeasure());
    // Circle and fill groups change the fill color that text is drawn with.
    if (groups.length) body += rgbTriple(d.fg) + ' rg\n';
    for (const t of texts) {
      const w = width(t.s, t.size);
      const tx = t.anchor === 'middle' ? t.x - w / 2 : t.anchor === 'end' ? t.x - w : t.x;
      body +=
        'BT /F1 ' +
        num(t.size) +
        ' Tf 1 0 0 1 ' +
        num(tx) +
        ' ' +
        num(d.height - t.y) +
        ' Tm ' +
        psString(t.s) +
        ' Tj ET\n';
    }
  }
  return body;
}

export interface PlaceOptions {
  /** Points per drawing unit. */
  scale: number;
  /** Where the drawing's bottom left corner goes on the page, in points. Default 0, 0. */
  x?: number;
  y?: number;
  measure?: MeasureText;
}

/** A drawing scaled and placed on a page, wrapped in `q` and `Q`. */
export function pdfPlaced(d: Drawing, options: PlaceOptions): string {
  const s = num(options.scale);
  return (
    'q\n' +
    s +
    ' 0 0 ' +
    s +
    ' ' +
    num(options.x ?? 0) +
    ' ' +
    num(options.y ?? 0) +
    ' cm\n' +
    pdfDrawingOps(d, options.measure) +
    'Q\n'
  );
}

export interface PdfPage {
  /** Page size in points. */
  width: number;
  height: number;
  /** The page's content stream. ASCII only. */
  content: string;
}

export interface PdfDocumentOptions {
  /** The /Producer entry in the document information. */
  producer: string;
  /**
   * Make Helvetica available to every page as /F1. The font and the document
   * information then come before the pages (objects 3 and 4); without it the
   * document information is the last object.
   */
  helvetica?: boolean;
  /**
   * Let pages with the same content string share one content stream object,
   * so that many identical pages (Graph Paper's 1 to 100 copies) cost little
   * more than one. Off by default; without it each page has its own stream.
   */
  shareContents?: boolean;
}

/** A PDF file as text. Every character is ASCII, so the string length is the byte length. */
export function pdfDocument(pages: readonly PdfPage[], options: PdfDocumentOptions): string {
  if (!options.helvetica && pages.some((p) => /\/F1\b/.test(p.content))) {
    throw new Error('A page uses the font /F1, so the document needs helvetica: true');
  }
  const info = '<< /Producer ' + psString(options.producer) + ' >>';
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', ''];
  let infoRef = 0;
  if (options.helvetica) {
    objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    objs.push(info);
    infoRef = objs.length;
  }
  const resources = options.helvetica ? '<< /Font << /F1 3 0 R >> >>' : '<< >>';
  const kids: string[] = [];
  // Object number of the content stream for each content string, when shared.
  const streams = new Map<string, number>();
  for (const p of pages) {
    const n = objs.length + 1;
    kids.push(n + ' 0 R');
    const shared = options.shareContents ? streams.get(p.content) : undefined;
    const contents = shared ?? n + 1;
    objs.push(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' +
        num(p.width) +
        ' ' +
        num(p.height) +
        '] /Resources ' +
        resources +
        ' /Contents ' +
        contents +
        ' 0 R >>',
    );
    if (shared !== undefined) continue;
    if (options.shareContents) streams.set(p.content, contents);
    objs.push('<< /Length ' + p.content.length + ' >>\nstream\n' + p.content + 'endstream');
  }
  if (!options.helvetica) {
    objs.push(info);
    infoRef = objs.length;
  }
  objs[1] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + pages.length + ' >>';

  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += i + 1 + ' 0 obj\n' + o + '\nendobj\n';
  });
  const xref = out.length;
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
  for (const off of offsets) out += String(off).padStart(10, '0') + ' 00000 n \n';
  out +=
    'trailer\n<< /Size ' +
    (objs.length + 1) +
    ' /Root 1 0 R /Info ' +
    infoRef +
    ' 0 R >>\nstartxref\n' +
    xref +
    '\n%%EOF\n';
  // Offsets and lengths above count characters, which are bytes only for ASCII.
  if (/[\u0080-\uffff]/.test(out)) throw new RangeError('PDF content must be ASCII');
  return out;
}

export interface DrawingPdfOptions extends PdfDocumentOptions {
  /** Points per drawing unit. */
  scale: number;
  /** Page size in points. Defaults to the drawing's size times the scale. */
  pageWidth?: number;
  pageHeight?: number;
  measure?: MeasureText;
}

/**
 * A one-page PDF with the drawing filling the page, as text. Helvetica is
 * included when the drawing has text, unless `helvetica` says otherwise.
 */
export function drawingPdf(d: Drawing, options: DrawingPdfOptions): string {
  const page: PdfPage = {
    width: options.pageWidth ?? d.width * options.scale,
    height: options.pageHeight ?? d.height * options.scale,
    content: pdfPlaced(d, { scale: options.scale, measure: options.measure }),
  };
  return pdfDocument([page], {
    ...options,
    helvetica: options.helvetica ?? !!d.texts?.length,
  });
}

/** A PDF file's text as a blob. */
export function pdfBlob(pdf: string): Blob {
  return new Blob([pdf], { type: 'application/pdf' });
}
