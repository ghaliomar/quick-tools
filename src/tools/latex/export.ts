// SVG and PNG files from MathJax's SVG output.
//
// MathJax draws in units of 1/1000 em and sizes the SVG in ex, relative to the
// surrounding text. Exported files are sized for 10 pt text, the default size
// of a LaTeX document, and use black ink on a transparent background. The size
// command (\Large and so on) is part of the TeX, so it is already in the
// drawing.

import { canvasToPng, setPngDpi } from '../../shared/export/png';

/** Text size, in points, that exported files are drawn at. */
export const EXPORT_FONT_PT = 10;

/** Resolution of downloaded PNG files. */
export const PNG_DPI = 300;

/** Longest side of a PNG, in pixels. Browsers refuse larger canvases. */
export const MAX_PNG_SIDE = 16384;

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

/** Size in points of a drawing measured in 1/1000 em, at `fontPt` points per em. */
export function pointSize(box: Size, fontPt = EXPORT_FONT_PT): Size {
  return { width: (box.width / 1000) * fontPt, height: (box.height / 1000) * fontPt };
}

/** Size in whole pixels (rounded up, at least 1) of the drawing at `dpi`. */
export function pngSize(box: Size, dpi = PNG_DPI, fontPt = EXPORT_FONT_PT): Size {
  const pt = pointSize(box, fontPt);
  const px = (value: number) => Math.max(1, Math.ceil((value / 72) * dpi));
  return { width: px(pt.width), height: px(pt.height) };
}

/** Whether a PNG of this size can be drawn. */
export function fitsCanvas(size: Size): boolean {
  return size.width <= MAX_PNG_SIDE && size.height <= MAX_PNG_SIDE;
}

/** A length for an SVG attribute, with at most three decimals. */
function length(value: number, unit: 'pt' | 'px'): string {
  return `${Number(value.toFixed(3))}${unit}`;
}

// Attributes MathJax adds for the page: layout, accessibility and data-* notes
// about the source. A file needs none of them.
const PAGE_ATTRIBUTES = ['style', 'role', 'focusable', 'aria-hidden', 'aria-label'];

/**
 * A standalone SVG file of MathJax's output, `width` by `height` in `unit`,
 * with black ink wherever the page uses the text color.
 */
export function svgFile(svg: Element, size: Size, unit: 'pt' | 'px'): string {
  const copy = svg.cloneNode(true) as Element;
  for (const name of PAGE_ATTRIBUTES) copy.removeAttribute(name);
  copy.setAttribute('width', length(size.width, unit));
  copy.setAttribute('height', length(size.height, unit));
  for (const element of [copy, ...copy.querySelectorAll('*')]) {
    for (const { name, value } of [...element.attributes]) {
      if (name.startsWith('data-')) element.removeAttribute(name);
      else if (value.includes('currentColor')) {
        element.setAttribute(name, value.replaceAll('currentColor', EXPORT_INK));
      }
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(copy)}\n`;
}

/** The SVG file for download, sized in points for 10 pt text. */
export function svgDownload(svg: Element): string {
  const box = viewBoxSize(svg);
  if (!box) throw new Error('The SVG has no viewBox');
  return svgFile(svg, pointSize(box), 'pt');
}

/** A PNG of MathJax's output at 300 dpi, with the resolution recorded in the file. */
export async function pngDownload(svg: Element): Promise<Blob> {
  const box = viewBoxSize(svg);
  if (!box) throw new Error('The SVG has no viewBox');
  const size = pngSize(box);
  if (!fitsCanvas(size)) {
    throw new Error(`${size.width} × ${size.height} px is too large for a PNG`);
  }
  // Drawn at its own pixel size, so the browser renders the vector shapes at
  // full resolution instead of scaling a smaller bitmap.
  const markup = svgFile(svg, size, 'px');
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
    context.drawImage(image, 0, 0, size.width, size.height);
    const png = await canvasToPng(canvas);
    const bytes = setPngDpi(new Uint8Array(await png.arrayBuffer()), PNG_DPI);
    return new Blob([bytes], { type: 'image/png' });
  } finally {
    URL.revokeObjectURL(url);
  }
}
