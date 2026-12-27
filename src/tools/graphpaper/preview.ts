// The preview: the page outline and the margins, which are not exported, under
// the drawing itself.

import type { Drawing } from '../../shared/export/drawing.ts';
import { num } from '../../shared/export/number.ts';
import { svgMarkup } from '../../shared/export/svg.ts';
import type { Sheet } from './geometry.ts';

/** The inside of an `<svg>` element made by `svgMarkup`. */
function svgInner(markup: string): string {
  return markup.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
}

/**
 * SVG markup for the preview. The page is filled with the chosen background
 * (or the panel color), the margins are a dashed outline, and the drawing
 * keeps its own colors. Every value in it is a number or a checked color.
 */
export function previewMarkup(sheet: Sheet, d: Drawing): string {
  const w = num(sheet.width);
  const h = num(sheet.height);
  const a = sheet.area;
  const fill = d.bg ? ` style="fill:${d.bg}"` : '';
  const inner = svgInner(svgMarkup({ ...d, bg: null }));
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Preview of the page">` +
    `<rect class="gp-page${d.bg ? ' gp-page-filled' : ''}" width="${w}" height="${h}"${fill}/>` +
    `<rect class="gp-margin" x="${num(a.x0)}" y="${num(a.y0)}" width="${num(Math.max(0, a.x1 - a.x0))}" height="${num(Math.max(0, a.y1 - a.y0))}"/>` +
    inner +
    `<rect class="gp-outline" width="${w}" height="${h}"/>` +
    '</svg>'
  );
}
