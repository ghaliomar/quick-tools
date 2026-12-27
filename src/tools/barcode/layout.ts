// Bars and text of a barcode in module units, y downwards.

import type { DrawingText, Rect } from '../../shared/export/index.ts';
import { FORMATS } from './formats.ts';
import type { Encoded, Format } from './types.ts';

/** Modules between the main symbol and an add-on (GS1: 7 to 12, 9 to 12 for UPC). */
export const ADDON_GAP = 9;
/** Quiet zone after an add-on, in modules. */
export const ADDON_QZ = 5;
/** Width of ITF-14 bearer bars, in modules. */
export const BEARER = 5;

export interface LayoutOptions {
  /** Bar height in modules. */
  height: number;
  showText: boolean;
  /** Include the quiet zones. */
  quiet: boolean;
  /** Draw ITF-14 bearer bars. */
  bearer: boolean;
}

export interface Layout {
  /** Size in modules. */
  W: number;
  H: number;
  rects: Rect[];
  texts: DrawingText[];
  /** Modules in the main symbol. */
  len: number;
  /** Margins left and right, in modules. */
  qz: [number, number];
}

export function layout(format: Format, enc: Encoded, opts: LayoutOptions): Layout {
  const F = FORMATS[format];
  const fs = F.text;
  const H = opts.height;
  const len = enc.bits.length;
  const qz: [number, number] = opts.quiet ? [F.qz[0], F.qz[1]] : [0, 0];
  const kind = enc.text.kind;
  const show = opts.showText;
  // Digits printed outside the bars need room even without quiet zones.
  if (show && kind === 'ean13') qz[0] = Math.max(qz[0], 8);
  if (show && (kind === 'upca' || kind === 'upce')) {
    qz[0] = Math.max(qz[0], 6);
    qz[1] = Math.max(qz[1], 6);
  }
  // An add-on sits a fixed gap after the main symbol, with its own quiet zone after it.
  const addon = enc.addon;
  const addLen = addon ? addon.bits.length : 0;
  if (addon) qz[1] = ADDON_GAP + addLen + (opts.quiet ? ADDON_QZ : 0);
  const bearer = enc.bearer && opts.bearer ? BEARER : 0;
  // The bearer frame encloses the quiet zones; bars touching the frame would merge with it.
  if (bearer) {
    qz[0] = Math.max(qz[0], F.qz[0]);
    qz[1] = Math.max(qz[1], F.qz[1]);
  }
  const x0 = qz[0] + bearer;
  const y0 = bearer;
  const ext = F.ean && show ? 5 : 0; // guard bars run 5 modules into the digits
  const tallAt = (m: number) => (enc.tall ? (enc.tall[m] ?? false) : false);
  const rects: Rect[] = [];
  for (let m = 0; m < len;) {
    if (enc.bits[m] !== '1') {
      m++;
      continue;
    }
    const start = m;
    const tall = tallAt(m);
    while (m < len && enc.bits[m] === '1' && tallAt(m) === tall) m++;
    rects.push([x0 + start, y0, m - start, H + (tall ? ext : 0)]);
  }
  // Add-on bars start below the add-on's digits (printed above them) and end
  // level with the main symbol's guard bars.
  const addX = x0 + len + ADDON_GAP;
  const addTop = show ? Math.round(0.72 * fs + 2) : 0;
  if (addon) {
    for (let m = 0; m < addLen;) {
      if (addon.bits[m] !== '1') {
        m++;
        continue;
      }
      const a0 = m;
      while (m < addLen && addon.bits[m] === '1') m++;
      rects.push([addX + a0, y0 + addTop, m - a0, H + ext - addTop]);
    }
  }
  const W = qz[0] + len + qz[1] + 2 * bearer;
  if (bearer) {
    // Frame around the symbol and its quiet zones.
    rects.push(
      [0, 0, W, bearer],
      [0, bearer + H, W, bearer],
      [0, bearer, bearer, H],
      [W - bearer, bearer, bearer, H],
    );
  }
  const texts: DrawingText[] = [];
  let total = y0 + H + bearer;
  if (show) {
    const cap = 0.72 * fs;
    if (F.ean) {
      const base = y0 + H + 1 + cap;
      const s = enc.text.s;
      const digit = (
        ch: string | undefined,
        x: number,
        size = fs,
        anchor: DrawingText['anchor'] = 'middle',
      ) => texts.push({ s: ch ?? '', x, y: base, size, anchor });
      const leftAt = (j: number) => x0 + 3 + 7 * j + 3.5;
      const rightAt = (j: number, half: number) => x0 + 3 + 7 * half + 5 + 7 * j + 3.5;
      if (kind === 'ean13') {
        digit(s[0], x0 - 1, fs, 'end');
        for (let j = 0; j < 6; j++) {
          digit(s[1 + j], leftAt(j));
          digit(s[7 + j], rightAt(j, 6));
        }
      } else if (kind === 'ean8') {
        for (let j = 0; j < 4; j++) {
          digit(s[j], leftAt(j));
          digit(s[4 + j], rightAt(j, 4));
        }
      } else if (kind === 'upce') {
        digit(s[0], x0 - 1, fs * 0.75, 'end');
        for (let j = 0; j < 6; j++) digit(s[1 + j], leftAt(j));
        digit(s[7], x0 + len + 1, fs * 0.75, 'start');
      } else {
        digit(s[0], x0 - 1, fs * 0.75, 'end');
        for (let j = 1; j < 6; j++) digit(s[j], leftAt(j));
        for (let j = 0; j < 5; j++) digit(s[6 + j], rightAt(j, 6));
        digit(s[11], x0 + len + 1, fs * 0.75, 'start');
      }
      if (addon) {
        // Add-on digits above its bars, each over its 7 modules.
        for (let j = 0; j < addon.s.length; j++) {
          texts.push({
            s: addon.s[j] ?? '',
            x: addX + 4 + 9 * j + 3.5,
            y: y0 + 0.72 * fs,
            size: fs,
            anchor: 'middle',
          });
        }
      }
      total = base + 1.5;
    } else {
      const b2 = y0 + H + bearer + 0.35 * fs + cap;
      texts.push({ s: enc.text.s, x: W / 2, y: b2, size: fs, anchor: 'middle' });
      total = b2 + 0.3 * fs;
    }
  }
  return { W, H: total, rects, texts, len, qz };
}
