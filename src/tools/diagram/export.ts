// Sizes and files for downloads: SVG, PNG and PDF.
//
// WaveDrom and Mermaid size their SVG in px and Graphviz in pt. Files keep
// that unit. PNG is drawn at 1, 2 or 4 pixels per px and records 96, 192 or
// 384 dpi, and PDF uses 1 px = 0.75 pt.

import { fitsCanvas, svgFile, svgPng, viewBoxSize, type Size } from '../../shared/export/svg-image';

export type { Size };

/** Points per CSS pixel. */
export const PT_PER_PX = 0.75;

/** Largest PDF page side, in points: the limit in the PDF specification. */
export const MAX_PDF_SIDE = 14_400;

const UNITS: Readonly<Record<string, number>> = {
  '': 1,
  px: 1,
  pt: 4 / 3,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
};

/** An SVG length in CSS px, or null for relative lengths (%, em) and other text. */
export function lengthPx(value: string | null): number | null {
  const match = /^\s*([+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(px|pt|pc|in|cm|mm)?\s*$/i.exec(
    value ?? '',
  );
  if (!match) return null;
  const number = Number(match[1]);
  const factor = UNITS[(match[2] ?? '').toLowerCase()];
  if (factor === undefined || !Number.isFinite(number) || number <= 0) return null;
  return number * factor;
}

/**
 * The size of a drawing in CSS px: its width and height attributes when both
 * are absolute lengths, otherwise its viewBox (Mermaid writes width="100%").
 */
export function diagramSize(svg: Element): Size | null {
  const width = lengthPx(svg.getAttribute('width'));
  const height = lengthPx(svg.getAttribute('height'));
  if (width !== null && height !== null) return { width, height };
  return viewBoxSize(svg);
}

/** The unit a file is written in: pt when the library sized the drawing in pt. */
export function fileUnit(svg: Element): 'pt' | 'px' {
  return /pt\s*$/i.test(svg.getAttribute('width') ?? '') ? 'pt' : 'px';
}

/** The SVG file for a drawing, in its own unit. */
export function svgDownload(svg: Element): string {
  const size = diagramSize(svg);
  if (!size) throw new Error('The drawing has no size');
  const unit = fileUnit(svg);
  const scale = unit === 'pt' ? PT_PER_PX : 1;
  return svgFile(svg, { width: size.width * scale, height: size.height * scale }, unit);
}

/** Size in whole pixels (rounded up, at least 1) of a PNG at `scale` pixels per px. */
export function pngSize(size: Size, scale: number): Size {
  const px = (value: number) => Math.max(1, Math.ceil(value * scale));
  return { width: px(size.width), height: px(size.height) };
}

/** Resolution recorded in a PNG at `scale` pixels per px. */
export function pngDpi(scale: number): number {
  return 96 * scale;
}

/** PDF page size in points. */
export function pdfSize(size: Size): Size {
  return { width: size.width * PT_PER_PX, height: size.height * PT_PER_PX };
}

/** Whether a PDF page of this size (in points) is allowed. */
export function fitsPdf(size: Size): boolean {
  return size.width <= MAX_PDF_SIDE && size.height <= MAX_PDF_SIDE;
}

const WHITE = '#ffffff';

/** A PNG of the drawing. Check the size with `fitsCanvas` first. */
export async function pngDownload(svg: Element, scale: number, white: boolean): Promise<Blob> {
  const size = diagramSize(svg);
  if (!size) throw new Error('The drawing has no size');
  const pixels = pngSize(size, scale);
  if (!fitsCanvas(pixels)) {
    throw new Error(`${pixels.width} × ${pixels.height} px is too large for a PNG`);
  }
  return svgPng(svg, pixels, { dpi: pngDpi(scale), ...(white && { background: WHITE }) });
}

const GENERIC = /\b(sans-serif|serif|monospace|cursive|fantasy)\b/i;

/** A font-family list that ends in a generic family, so svg2pdf picks a standard PDF font. */
export function withGenericFont(list: string): string {
  return GENERIC.test(list) ? list : `${list.trim()}, sans-serif`;
}

/**
 * `normal` or `bold` for a CSS font weight. The standard PDF fonts come in
 * these two weights, and svg2pdf falls back to Times for any other value
 * (WaveDrom's logic diagrams use 500, Mermaid uses bolder).
 */
export function pdfFontWeight(weight: string): 'normal' | 'bold' {
  const value = weight.trim().toLowerCase();
  if (value === 'bold' || value === 'bolder') return 'bold';
  const number = Number(value);
  return Number.isFinite(number) && number >= 600 ? 'bold' : 'normal';
}

/** A font size in pt written in px, which svg2pdf reads (it draws pt sizes at size 0). */
function sizeInPx(size: string): string {
  const match = /^\s*([\d.]+)pt\s*$/i.exec(size);
  return match ? `${Number((Number(match[1]) * (4 / 3)).toFixed(3))}px` : size;
}

/** Ids svg2pdf can look up: it fails on ids that do not start with a letter or _. */
const PLAIN_ID = /^[A-Za-z_][\w-]*$/;

/**
 * A copy of the drawing for svg2pdf:
 * - font lists end in a generic family, since svg2pdf falls back to Times
 *   for names it does not know, such as Helvetica with a capital or B612;
 * - font weights are normal or bold;
 * - font sizes in pt become px (WaveDrom sizes its text in pt);
 * - ids that do not start with a letter, such as WaveDrom's #000 and #0m1
 *   bricks, are renamed along with every reference to them.
 */
export function pdfReady(svg: Element): Element {
  const copy = svg.cloneNode(true) as Element;
  const elements = [copy, ...copy.querySelectorAll('*')];
  const renamed = new Map<string, string>();
  for (const element of elements) {
    const id = element.getAttribute('id');
    if (id === null || PLAIN_ID.test(id)) continue;
    const name = `pdf-id-${renamed.size + 1}`;
    renamed.set(id, name);
    element.setAttribute('id', name);
  }
  const reference = (value: string) =>
    value.replace(/url\(\s*(['"]?)#([^'")]+)\1\s*\)/g, (all, quote: string, id: string) => {
      const name = renamed.get(id);
      return name ? `url(${quote}#${name}${quote})` : all;
    });
  const fixCss = (css: string) =>
    reference(
      css
        .replace(/font-family\s*:\s*([^;}]+)/gi, (_all, list: string) => {
          return `font-family:${withGenericFont(list)}`;
        })
        .replace(/font-weight\s*:\s*([^;}!]+)/gi, (_all, weight: string) => {
          return `font-weight:${pdfFontWeight(weight)}`;
        })
        .replace(/font-size\s*:\s*([\d.]+pt)/gi, (_all, size: string) => {
          return `font-size:${sizeInPx(size)}`;
        }),
    );
  for (const element of elements) {
    for (const { name, value } of [...element.attributes]) {
      if (name === 'font-family') element.setAttribute(name, withGenericFont(value));
      else if (name === 'font-weight') element.setAttribute(name, pdfFontWeight(value));
      else if (name === 'font-size') element.setAttribute(name, sizeInPx(value));
      else if (name === 'style') element.setAttribute(name, fixCss(value));
      else if (name === 'href' || name.endsWith(':href')) {
        const target = renamed.get(value.trim().slice(1));
        if (value.trim().startsWith('#') && target) {
          element.setAttributeNS(
            element.getAttributeNode(name)?.namespaceURI ?? null,
            name,
            `#${target}`,
          );
        }
      } else if (value.includes('url(')) element.setAttribute(name, reference(value));
    }
    if (element.localName === 'style' && element.textContent) {
      element.textContent = fixCss(element.textContent);
    }
  }
  return copy;
}

/** A one-page vector PDF of the drawing, the size of the drawing. */
export async function pdfDownload(svg: Element, white: boolean): Promise<Blob> {
  const size = diagramSize(svg);
  if (!size) throw new Error('The drawing has no size');
  const page = pdfSize(size);
  if (!fitsPdf(page)) throw new Error('The drawing is too large for a PDF page');
  const [{ jsPDF }, { svg2pdf }] = await Promise.all([import('jspdf'), import('svg2pdf.js')]);
  const doc = new jsPDF({
    orientation: page.width > page.height ? 'landscape' : 'portrait',
    unit: 'pt',
    format: [page.width, page.height],
    compress: true,
  });
  if (white) {
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, page.width, page.height, 'F');
  }
  await svg2pdf(pdfReady(svg), doc, {
    x: 0,
    y: 0,
    width: page.width,
    height: page.height,
    loadExternalStyleSheets: false,
    loadImages: false,
  });
  return doc.output('blob');
}
