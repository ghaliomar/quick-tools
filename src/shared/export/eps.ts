// Encapsulated PostScript for a drawing.

import { type Drawing, type DrawingGroup, psString } from './drawing.ts';
import { num, rgbTriple } from './number.ts';
import {
  capIndex,
  circleSubpaths,
  evenDash,
  joinIndex,
  PS_PATH_OPS,
  psPath,
  strokeStyle,
  subpaths,
} from './paths.ts';

export interface EpsOptions {
  /** The %%Creator comment. */
  creator: string;
  /** Points per drawing unit. */
  scale: number;
  /** Bounding box size in points. Defaults to the drawing's size times the scale. */
  pageWidth?: number;
  pageHeight?: number;
}

/**
 * PostScript for one group, or '' when it draws nothing. A stroke group sets
 * every stroke setting it uses, so nothing carries over from earlier groups.
 */
export function epsGroupOps(g: DrawingGroup, height: number): string {
  if (g.type === 'circles') {
    const circles = circleSubpaths(g.circles);
    if (!circles.length) return '';
    return (
      rgbTriple(g.color) +
      ' setrgbcolor\nnewpath\n' +
      psPath(circles, height, PS_PATH_OPS) +
      'fill\n'
    );
  }
  if (g.type === 'fill') {
    const subs = subpaths(g.path);
    if (!subs.length) return '';
    return (
      rgbTriple(g.color) + ' setrgbcolor\nnewpath\n' + psPath(subs, height, PS_PATH_OPS) + 'fill\n'
    );
  }
  const style = strokeStyle(g);
  const subs = subpaths(g.path);
  if (!subs.length) return '';
  return (
    rgbTriple(g.color) +
    ' setrgbcolor ' +
    num(style.width) +
    ' setlinewidth ' +
    capIndex(style.cap) +
    ' setlinecap ' +
    joinIndex(style.join) +
    ' setlinejoin 4 setmiterlimit [' +
    evenDash(style.dash).map(num).join(' ') +
    '] ' +
    num(style.dashOffset) +
    ' setdash\nnewpath\n' +
    psPath(subs, height, PS_PATH_OPS) +
    'stroke\n'
  );
}

/** An EPS file as text. Text is set in Helvetica. */
export function drawingEps(d: Drawing, options: EpsOptions): string {
  const s = options.scale;
  const W = options.pageWidth ?? d.width * s;
  const H = options.pageHeight ?? d.height * s;
  const texts = d.texts ?? [];
  let out =
    '%!PS-Adobe-3.0 EPSF-3.0\n%%Creator: ' +
    options.creator +
    '\n' +
    '%%BoundingBox: 0 0 ' +
    Math.ceil(W) +
    ' ' +
    Math.ceil(H) +
    '\n' +
    '%%HiResBoundingBox: 0 0 ' +
    num(W) +
    ' ' +
    num(H) +
    '\n' +
    '%%LanguageLevel: 2\n' +
    (texts.length ? '%%DocumentNeededResources: font Helvetica\n' : '') +
    '%%EndComments\n' +
    'gsave\n' +
    num(s) +
    ' ' +
    num(s) +
    ' scale\n';
  if (d.bg) {
    out +=
      rgbTriple(d.bg) + ' setrgbcolor\n0 0 ' + num(d.width) + ' ' + num(d.height) + ' rectfill\n';
  }
  const groups = d.groups ?? [];
  if (d.rects.length || !groups.length) {
    out += rgbTriple(d.fg) + ' setrgbcolor\n';
    for (const [x, y, w, h] of d.rects) {
      out += num(x) + ' ' + num(d.height - y - h) + ' ' + num(w) + ' ' + num(h) + ' rectfill\n';
    }
  }
  for (const g of groups) out += epsGroupOps(g, d.height);
  // Groups change the color that text is drawn with.
  if (groups.length && texts.length) out += rgbTriple(d.fg) + ' setrgbcolor\n';
  for (const t of texts) {
    const shift =
      t.anchor === 'middle'
        ? ' dup stringwidth pop 2 div neg 0 rmoveto'
        : t.anchor === 'end'
          ? ' dup stringwidth pop neg 0 rmoveto'
          : '';
    out +=
      '/Helvetica findfont ' +
      num(t.size) +
      ' scalefont setfont\n' +
      num(t.x) +
      ' ' +
      num(d.height - t.y) +
      ' moveto ' +
      psString(t.s) +
      shift +
      ' show\n';
  }
  return out + 'grestore\nshowpage\n%%EOF\n';
}

/** An EPS file's text as a blob. */
export function epsBlob(eps: string): Blob {
  return new Blob([eps], { type: 'application/postscript' });
}
