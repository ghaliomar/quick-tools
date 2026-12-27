// Encapsulated PostScript for a drawing.

import { type Drawing, psString } from './drawing.ts';
import { num, rgbTriple } from './number.ts';

export interface EpsOptions {
  /** The %%Creator comment. */
  creator: string;
  /** Points per drawing unit. */
  scale: number;
  /** Bounding box size in points. Defaults to the drawing's size times the scale. */
  pageWidth?: number;
  pageHeight?: number;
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
  out += rgbTriple(d.fg) + ' setrgbcolor\n';
  for (const [x, y, w, h] of d.rects) {
    out += num(x) + ' ' + num(d.height - y - h) + ' ' + num(w) + ' ' + num(h) + ' rectfill\n';
  }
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
