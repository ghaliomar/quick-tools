import { describe, expect, it } from 'vitest';
import {
  darkRuns,
  encodeQr,
  isDark,
  matrixRows,
  qrDrawing,
  textQr,
  utf8Length,
  type QrSymbol,
} from './encode.ts';

/** A symbol from rows of 0 and 1, for tests that need no real code. */
function symbolOf(rows: string[]): QrSymbol {
  return {
    version: 1,
    size: rows.length,
    ecc: 'M',
    mask: 0,
    modules: rows.map((row) => [...row].map((c) => c === '1')),
  };
}

describe('encodeQr', () => {
  it('encodes in the smallest version at the level asked', () => {
    const result = encodeQr('https://ghaliomar.com/quick-tools/qr/', 'M');
    if (!result.ok) throw new Error(result.message);
    expect(result.symbol.version).toBe(3);
    expect(result.symbol.size).toBe(29);
    expect(result.symbol.ecc).toBe('M');
    expect(result.symbol.modules).toHaveLength(29);
    expect(result.symbol.mask).toBeGreaterThanOrEqual(0);
    expect(result.symbol.mask).toBeLessThanOrEqual(7);
  });

  it('raises the level when a higher one fits at the same size', () => {
    const result = encodeQr(
      'WIFI:T:WPA;S:Caf\u00e9\\;Net \\"5G\\";P:p@ss\\:w\\,rd\\\\1;H:true;;',
      'L',
    );
    if (!result.ok) throw new Error(result.message);
    expect(result.symbol.version).toBe(4);
    expect(result.symbol.ecc).toBe('M');
  });

  it('reports text that is too long', () => {
    const result = encodeQr('x'.repeat(3000), 'L');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.tooLong).toBe(true);
  });

  it('draws the finder pattern in the top left corner', () => {
    const result = encodeQr('A', 'L');
    if (!result.ok) throw new Error(result.message);
    expect(
      matrixRows(result.symbol)
        .slice(0, 7)
        .map((row) => row.slice(0, 7)),
    ).toEqual(['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111']);
  });
});

describe('drawing', () => {
  const symbol = symbolOf(['101', '011', '110']);

  it('treats modules outside the grid as light', () => {
    expect(isDark(symbol, 0, 0)).toBe(true);
    expect(isDark(symbol, -1, 0)).toBe(false);
    expect(isDark(symbol, 3, 2)).toBe(false);
  });

  it('writes each run of dark modules as one rectangle, offset by the quiet zone', () => {
    expect(darkRuns(symbol, 0)).toEqual([
      [0, 0, 1, 1],
      [2, 0, 1, 1],
      [1, 1, 2, 1],
      [0, 2, 2, 1],
    ]);
    expect(darkRuns(symbol, 4)[0]).toEqual([4, 4, 1, 1]);
  });

  it('sizes the drawing with the quiet zone on each side', () => {
    const d = qrDrawing(symbol, 2, '#000000', null);
    expect(d.width).toBe(7);
    expect(d.height).toBe(7);
    expect(d.bg).toBeNull();
    expect(d.rects).toEqual(darkRuns(symbol, 2));
  });
});

describe('textQr', () => {
  const symbol = symbolOf(['101', '010', '110']);

  it('puts two module rows on each line', () => {
    expect(textQr(symbol, 0, false)).toBe('▀▄▀\n▀▀ ');
  });

  it('swaps dark and light for dark backgrounds, with a dark bottom edge', () => {
    expect(textQr(symbol, 0, true)).toBe('▄▀▄\n▄▄█');
  });

  it('includes the quiet zone', () => {
    expect(textQr(symbol, 1, false).split('\n')).toEqual([' ▄ ▄ ', ' ▄█  ', '     ']);
  });

  it('matches the old page for a real code', () => {
    const result = encodeQr('Hello', 'M');
    if (!result.ok) throw new Error(result.message);
    const s = result.symbol;
    const border = 4;
    const n = s.size + 2 * border;
    // The old page's loop, written out again.
    const old = (darkBg: boolean) => {
      const dark = (x: number, y: number) => {
        const d = s.modules[y - border]?.[x - border] ?? false;
        return darkBg ? !d : d;
      };
      const lines: string[] = [];
      for (let y = 0; y < n; y += 2) {
        let line = '';
        for (let x = 0; x < n; x++) {
          const top = dark(x, y);
          const bot = y + 1 < n ? dark(x, y + 1) : darkBg;
          line += top && bot ? '█' : top ? '▀' : bot ? '▄' : ' ';
        }
        lines.push(line);
      }
      return lines.join('\n');
    };
    expect(textQr(s, border, false)).toBe(old(false));
    expect(textQr(s, border, true)).toBe(old(true));
    expect(textQr(s, border, false).split('\n')).toHaveLength(Math.ceil(n / 2));
  });
});

describe('utf8Length', () => {
  it('counts UTF-8 bytes', () => {
    expect(utf8Length('abc')).toBe(3);
    expect(utf8Length('é')).toBe(2);
    expect(utf8Length('🌸')).toBe(4);
  });
});
