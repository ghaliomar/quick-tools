// SVG markup for a drawing.

import { DEFAULT_FONT, type Drawing, type DrawingGroup } from './drawing.ts';
import { num } from './number.ts';
import { arcPoint, circleSubpaths, strokeStyle, subpaths, type Subpath } from './paths.ts';

/**
 * Text escaped for XML content and attribute values. Control characters that
 * XML 1.0 does not allow are dropped, since they would make the file invalid.
 */
export function escapeXml(s: string): string {
  // The characters XML 1.0 forbids, control characters among them.
  // eslint-disable-next-line no-control-regex
  const forbidden = /[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g;
  return s
    .replace(forbidden, '')
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
}

export interface SvgOptions {
  /** `width` and `height` attributes with their units, such as '290' or '37.29mm'. Omitted when not given. */
  width?: string;
  height?: string;
  /** An accessible name. Adds `role="img"` and `aria-label`. */
  label?: string;
  /** Where `shape-rendering="crispEdges"` goes: on the root element or on the path. Default 'path'. */
  crispEdges?: 'svg' | 'path';
  /** The separator between the x and y of each move in the path data. Default ' '. */
  pathSeparator?: ' ' | ',';
  /** Font family for text. */
  fontFamily?: string;
}

/**
 * Path data for subpaths. Lines along an axis use `H` and `V`; arcs use `A`,
 * split into parts of at most 180 degrees so that a full circle is drawn.
 */
export function svgPathData(subs: readonly Subpath[], sep: ' ' | ',' = ' '): string {
  let d = '';
  for (const p of subs) {
    d += 'M' + num(p.x) + sep + num(p.y);
    let x = num(p.x);
    let y = num(p.y);
    for (const s of p.segments) {
      const sx = num(s.x);
      const sy = num(s.y);
      if (s.kind === 'L') {
        if (sy === y) d += 'H' + sx;
        else if (sx === x) d += 'V' + sy;
        else d += 'L' + sx + sep + sy;
      } else {
        const n = Math.max(1, Math.ceil(Math.abs(s.sweep) / 180 - 1e-9));
        const r = num(s.r);
        const flags = s.sweep > 0 ? ' 0 0 1 ' : ' 0 0 0 ';
        for (let i = 1; i <= n; i++) {
          const [ex, ey] =
            i === n ? [s.x, s.y] : arcPoint(s.cx, s.cy, s.r, s.start + (s.sweep * i) / n);
          d += 'A' + r + ' ' + r + flags + num(ex) + sep + num(ey);
        }
      }
      x = sx;
      y = sy;
    }
    if (p.closed) d += 'z';
  }
  return d;
}

/** One group as an SVG element, or '' when it draws nothing. */
function svgGroup(g: DrawingGroup, sep: ' ' | ','): string {
  if (g.type === 'circles') {
    const circles = circleSubpaths(g.circles);
    if (!circles.length) return '';
    let out = '<g fill="' + g.color + '">';
    for (const c of circles) {
      const s = c.segments[0];
      if (s?.kind !== 'A') continue;
      out += '<circle cx="' + num(s.cx) + '" cy="' + num(s.cy) + '" r="' + num(s.r) + '"/>';
    }
    return out + '</g>';
  }
  if (g.type === 'fill') {
    const subs = subpaths(g.path);
    return subs.length ? '<path d="' + svgPathData(subs, sep) + '" fill="' + g.color + '"/>' : '';
  }
  const style = strokeStyle(g);
  const subs = subpaths(g.path);
  if (!subs.length) return '';
  let out = '<path d="' + svgPathData(subs, sep) + '" fill="none" stroke="' + g.color + '"';
  out +=
    style.width === 0
      ? ' stroke-width="1" vector-effect="non-scaling-stroke"'
      : ' stroke-width="' + num(style.width) + '"';
  if (style.dash.length) out += ' stroke-dasharray="' + style.dash.map(num).join(' ') + '"';
  if (style.dashOffset) out += ' stroke-dashoffset="' + num(style.dashOffset) + '"';
  if (style.cap !== 'butt') out += ' stroke-linecap="' + style.cap + '"';
  if (style.join !== 'miter') out += ' stroke-linejoin="' + style.join + '"';
  return out + '/>';
}

/**
 * The drawing as one `<svg>` element: a background rectangle, one path with
 * every rectangle, the groups (one `<path>` per stroke or fill group, one
 * `<g>` of `<circle>` elements per circle group), then the texts.
 */
export function svgMarkup(d: Drawing, options: SvgOptions = {}): string {
  const sep = options.pathSeparator ?? ' ';
  const crispOnRoot = options.crispEdges === 'svg';
  const font = options.fontFamily ?? DEFAULT_FONT;
  let path = '';
  for (const [x, y, w, h] of d.rects) {
    path += 'M' + num(x) + sep + num(y) + 'h' + num(w) + 'v' + num(h) + 'h' + num(-w) + 'z';
  }
  let out =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
    num(d.width) +
    ' ' +
    num(d.height) +
    '"';
  if (options.width !== undefined) out += ' width="' + options.width + '"';
  if (options.height !== undefined) out += ' height="' + options.height + '"';
  if (crispOnRoot) out += ' shape-rendering="crispEdges"';
  if (options.label !== undefined)
    out += ' role="img" aria-label="' + escapeXml(options.label) + '"';
  out += '>';
  if (d.bg) {
    out +=
      '<rect width="' + num(d.width) + '" height="' + num(d.height) + '" fill="' + d.bg + '"/>';
  }
  const groups = d.groups ?? [];
  if (d.rects.length || !groups.length) {
    out +=
      '<path d="' +
      path +
      '" fill="' +
      d.fg +
      '"' +
      (crispOnRoot ? '' : ' shape-rendering="crispEdges"') +
      '/>';
  }
  for (const g of groups) out += svgGroup(g, sep);
  for (const t of d.texts ?? []) {
    out +=
      '<text x="' +
      num(t.x) +
      '" y="' +
      num(t.y) +
      '" font-family="' +
      font +
      '" font-size="' +
      num(t.size) +
      '" text-anchor="' +
      t.anchor +
      '" fill="' +
      d.fg +
      '">' +
      escapeXml(t.s) +
      '</text>';
  }
  return out + '</svg>';
}

/** A standalone SVG file: the XML declaration, the markup and a final newline. */
export function svgDocument(markup: string): string {
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + markup + '\n';
}

/** An SVG file as a blob. */
export function svgBlob(markup: string): Blob {
  return new Blob([svgDocument(markup)], { type: 'image/svg+xml' });
}
