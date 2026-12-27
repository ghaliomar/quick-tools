// SVG and PNG files from MathJax's SVG output.
//
// MathJax draws in units of 1/1000 em and sizes the SVG in ex, relative to the
// surrounding text. Exported files are sized for 10 pt text, the default size
// of a LaTeX document, times the factor of the chosen size (1.44 for \Large),
// and use black ink on a transparent background.

import { svgFile, svgPng, viewBoxSize, type Size } from '../../shared/export/svg-image';

export {
  EXPORT_INK,
  fitsCanvas,
  MAX_PNG_AREA,
  MAX_PNG_SIDE,
  svgFile,
  viewBoxSize,
  type Size,
} from '../../shared/export/svg-image';

/** Text size, in points, that exported files are drawn at. */
export const EXPORT_FONT_PT = 10;

/** Resolution of downloaded PNG files. */
export const PNG_DPI = 300;

/**
 * Size in points of a drawing measured in 1/1000 em, for text `scale` times
 * the size of 10 pt text.
 */
export function pointSize(box: Size, scale = 1): Size {
  const em = EXPORT_FONT_PT * scale;
  return { width: (box.width / 1000) * em, height: (box.height / 1000) * em };
}

/** Size in whole pixels (rounded up, at least 1) of the drawing at `dpi`. */
export function pngSize(box: Size, scale = 1, dpi = PNG_DPI): Size {
  const pt = pointSize(box, scale);
  const px = (value: number) => Math.max(1, Math.ceil((value / 72) * dpi));
  return { width: px(pt.width), height: px(pt.height) };
}

/** The SVG file for download, sized in points for text `scale` times 10 pt. */
export function svgDownload(svg: Element, scale = 1): string {
  const box = viewBoxSize(svg);
  if (!box) throw new Error('The SVG has no viewBox');
  return svgFile(svg, pointSize(box, scale), 'pt');
}

/** The PNG's size in pixels, or null when the SVG has no viewBox. */
export function pngDownloadSize(svg: Element, scale = 1): Size | null {
  const box = viewBoxSize(svg);
  return box ? pngSize(box, scale) : null;
}

/**
 * A PNG of MathJax's output at 300 dpi, with the resolution recorded in the
 * file. Check the size with `fitsCanvas` first.
 */
export async function pngDownload(svg: Element, scale = 1): Promise<Blob> {
  const size = pngDownloadSize(svg, scale);
  if (!size) throw new Error('The SVG has no viewBox');
  return svgPng(svg, size, { dpi: PNG_DPI });
}
