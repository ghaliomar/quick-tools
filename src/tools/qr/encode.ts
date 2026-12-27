// Encoding with Project Nayuki's library, and what is drawn from the result.

import type { Drawing, Rect } from '../../shared/export/index.ts';
import { qrcodegen } from '../../vendor/qrcodegen/qrcodegen.ts';

export type QrEcc = 'L' | 'M' | 'Q' | 'H';

export const qrEccLevels: readonly QrEcc[] = ['L', 'M', 'Q', 'H'];

const eccByName = {
  L: qrcodegen.QrCode.Ecc.LOW,
  M: qrcodegen.QrCode.Ecc.MEDIUM,
  Q: qrcodegen.QrCode.Ecc.QUARTILE,
  H: qrcodegen.QrCode.Ecc.HIGH,
};

/** An encoded code: the module grid without quiet zone, `modules[y][x]` true for dark. */
export interface QrSymbol {
  version: number;
  size: number;
  /** The level the code uses. It can be higher than asked when that fits at the same size. */
  ecc: QrEcc;
  /** The mask pattern the encoder chose, 0 to 7. */
  mask: number;
  modules: boolean[][];
}

export type EncodeResult =
  { ok: true; symbol: QrSymbol } | { ok: false; tooLong: boolean; message: string };

/**
 * Encodes text as UTF-8 (or the numeric or alphanumeric mode when the text
 * allows) in the smallest version that fits at the level asked. The encoder
 * raises the level when a higher one fits in the same version, and picks the
 * mask itself.
 */
export function encodeQr(text: string, ecc: QrEcc): EncodeResult {
  let code: qrcodegen.QrCode;
  try {
    code = qrcodegen.QrCode.encodeText(text, eccByName[ecc]);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return { ok: false, tooLong: /too long/i.test(message), message };
  }
  const modules: boolean[][] = [];
  for (let y = 0; y < code.size; y++) {
    const row: boolean[] = [];
    for (let x = 0; x < code.size; x++) row.push(code.getModule(x, y));
    modules.push(row);
  }
  return {
    ok: true,
    symbol: {
      version: code.version,
      size: code.size,
      ecc: qrEccLevels[code.errorCorrectionLevel.ordinal] ?? ecc,
      mask: code.mask,
      modules,
    },
  };
}

/** Whether a module is dark. Modules outside the grid (the quiet zone) are light. */
export function isDark(symbol: QrSymbol, x: number, y: number): boolean {
  return symbol.modules[y]?.[x] ?? false;
}

/** The grid as rows of 0 (light) and 1 (dark), the form the golden files use. */
export function matrixRows(symbol: QrSymbol): string[] {
  return symbol.modules.map((row) => row.map((dark) => (dark ? '1' : '0')).join(''));
}

/**
 * Each row's runs of dark modules as rectangles one module tall, in
 * coordinates that include `border` modules of quiet zone.
 */
export function darkRuns(symbol: QrSymbol, border: number): Rect[] {
  const runs: Rect[] = [];
  for (let y = 0; y < symbol.size; y++) {
    let x = 0;
    while (x < symbol.size) {
      if (!isDark(symbol, x, y)) {
        x++;
        continue;
      }
      const start = x;
      while (x < symbol.size && isDark(symbol, x, y)) x++;
      runs.push([start + border, y + border, x - start, 1]);
    }
  }
  return runs;
}

/** The code with its quiet zone as a drawing, one unit per module. `bg` null is transparent. */
export function qrDrawing(
  symbol: QrSymbol,
  border: number,
  fg: string,
  bg: string | null,
): Drawing {
  const n = symbol.size + 2 * border;
  return { width: n, height: n, rects: darkRuns(symbol, border), fg, bg };
}

/**
 * The code as text: two module rows per line in Unicode half blocks, quiet
 * zone included. `darkBackground` swaps dark and light, for light text on a
 * dark background; the bottom half of the last line is then dark too.
 */
export function textQr(symbol: QrSymbol, border: number, darkBackground: boolean): string {
  const n = symbol.size + 2 * border;
  const dark = (x: number, y: number) => isDark(symbol, x - border, y - border) !== darkBackground;
  const lines: string[] = [];
  for (let y = 0; y < n; y += 2) {
    let line = '';
    for (let x = 0; x < n; x++) {
      const top = dark(x, y);
      const bottom = y + 1 < n ? dark(x, y + 1) : darkBackground;
      line += top && bottom ? '█' : top ? '▀' : bottom ? '▄' : ' ';
    }
    lines.push(line);
  }
  return lines.join('\n');
}

/** Number of UTF-8 bytes in a text. */
export function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}
