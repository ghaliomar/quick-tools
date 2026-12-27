// SVG markup for a drawing.

import { DEFAULT_FONT, type Drawing } from './drawing.ts';
import { num } from './number.ts';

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
 * The drawing as one `<svg>` element: a background rectangle, one path with
 * every rectangle, then the texts.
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
  out +=
    '<path d="' +
    path +
    '" fill="' +
    d.fg +
    '"' +
    (crispOnRoot ? '' : ' shape-rendering="crispEdges"') +
    '/>';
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
