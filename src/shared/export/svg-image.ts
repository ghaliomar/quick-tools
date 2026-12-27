// SVG files and PNG images from an SVG element drawn by a library on the page
// (MathJax in the LaTeX Scratchpad; WaveDrom, Graphviz and Mermaid in the
// Diagram Scratchpad).

import { canvasToPng, setPngDpi } from './png';

/** Longest side of a PNG, in pixels. Browsers refuse larger canvases. */
export const MAX_PNG_SIDE = 16384;

/** Most pixels in a PNG: 4096 × 4096, the largest canvas iOS Safari draws. */
export const MAX_PNG_AREA = 4096 * 4096;

/** Ink color of exported files, in place of `currentColor`. */
export const EXPORT_INK = '#000000';

export interface Size {
  width: number;
  height: number;
}

/** Width and height of an SVG's viewBox, or null when it has none. */
export function viewBoxSize(svg: Element): Size | null {
  const parts = (svg.getAttribute('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (parts.length !== 4 || !parts.every(Number.isFinite)) return null;
  const [, , width = 0, height = 0] = parts;
  return width > 0 && height > 0 ? { width, height } : null;
}

/** Whether a PNG of this size can be drawn in every browser the page supports. */
export function fitsCanvas(size: Size): boolean {
  return (
    size.width <= MAX_PNG_SIDE &&
    size.height <= MAX_PNG_SIDE &&
    size.width * size.height <= MAX_PNG_AREA
  );
}

/** A length for an SVG attribute, with at most three decimals. */
function length(value: number, unit: 'pt' | 'px'): string {
  return `${Number(value.toFixed(3))}${unit}`;
}

// Attributes a library adds for the page: layout, accessibility and data-*
// notes about the source. A file needs none of them.
const PAGE_ATTRIBUTES = ['style', 'role', 'focusable', 'aria-hidden', 'aria-label'];

/**
 * A standalone SVG file of a library's output, `width` by `height` in `unit`,
 * with `ink` (black by default) wherever the page uses the text color.
 */
export function svgFile(
  svg: Element,
  size: Size,
  unit: 'pt' | 'px',
  ink: string = EXPORT_INK,
): string {
  const copy = svg.cloneNode(true) as Element;
  for (const name of PAGE_ATTRIBUTES) copy.removeAttribute(name);
  copy.setAttribute('width', length(size.width, unit));
  copy.setAttribute('height', length(size.height, unit));
  for (const element of [copy, ...copy.querySelectorAll('*')]) {
    for (const { name, value } of [...element.attributes]) {
      if (name.startsWith('data-')) element.removeAttribute(name);
      else if (value.includes('currentColor')) {
        element.setAttribute(name, value.replaceAll('currentColor', ink));
      }
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(copy)}\n`;
}

export interface SvgPngOptions {
  /** Resolution recorded in the file. */
  dpi: number;
  /** Fill behind the drawing, such as `#ffffff`. Transparent when left out. */
  background?: string;
  /** Ink in place of `currentColor`; black when left out. */
  ink?: string;
}

/**
 * A PNG of an SVG element at `size` pixels, with the resolution recorded in
 * the file. Check the size with `fitsCanvas` first.
 */
export async function svgPng(svg: Element, size: Size, options: SvgPngOptions): Promise<Blob> {
  if (!fitsCanvas(size)) {
    throw new Error(`${size.width} × ${size.height} px is too large for a PNG`);
  }
  // Drawn at its own pixel size, so the browser renders the vector shapes at
  // full resolution instead of scaling a smaller bitmap.
  const markup = svgFile(svg, size, 'px', options.ink);
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
  try {
    const image = new Image(size.width, size.height);
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas is not available');
    if (options.background) {
      context.fillStyle = options.background;
      context.fillRect(0, 0, size.width, size.height);
    }
    context.drawImage(image, 0, 0, size.width, size.height);
    const png = await canvasToPng(canvas);
    const bytes = setPngDpi(new Uint8Array(await png.arrayBuffer()), options.dpi);
    return new Blob([bytes], { type: 'image/png' });
  } finally {
    URL.revokeObjectURL(url);
  }
}
