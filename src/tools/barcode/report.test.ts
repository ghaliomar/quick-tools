import { describe, expect, it } from 'vitest';
import { encode } from './encode/index.ts';
import { layout } from './layout.ts';
import type { Barcode } from './output.ts';
import { barcodeReport, colorWarnings, magnification } from './report.ts';
import type { Encoded, Format } from './types.ts';

function barcode(format: Format, value: string, x: number, h: number): Barcode {
  const enc = encode(format, value) as Encoded;
  const lay = layout(format, enc, { height: h / x, showText: true, quiet: true, bearer: true });
  return { format, enc, lay, x, fg: '#000000', bg: '#ffffff' };
}

const settings = { quiet: true, bearer: true, dpi: 300, transparent: false, bgHex: '#ffffff' };

describe('color warnings', () => {
  it('passes black on white', () => {
    expect(colorWarnings('#000000', '#ffffff', false)).toEqual([]);
  });

  it('warns about light bars on dark, low contrast and red light', () => {
    expect(colorWarnings('#ffffff', '#000000', false)[0]?.text).toContain(
      'Light bars on a dark background',
    );
    expect(colorWarnings('#cccccc', '#ffffff', false)[0]?.text).toContain('Low contrast');
    expect(colorWarnings('#cc0000', '#ffffff', false).at(-1)?.text).toContain('red light');
    expect(colorWarnings('#000000', '#00aa00', false).at(-1)?.text).toContain('red light');
  });

  it('treats a transparent background as white paper', () => {
    expect(colorWarnings('#cccccc', '#000000', true)[0]?.text).toContain('on white paper');
  });
});

describe('barcode report', () => {
  it('describes the size and the PNG', () => {
    const r = barcodeReport(barcode('ean13', '5901234123457', 0.33, 22.85), {
      ...settings,
      h: 22.85,
    });
    expect(r.info).toBe('EAN-13 · 5901234123457 · 37.3 × 25.8 mm including margins');
    expect(r.pxinfo).toBe('→ 452 × 313 px, 4 px per bar module (prints at 0.339 mm)');
    expect(r.messages).toEqual([]);
  });

  it('warns about EAN sizes outside 80 to 200% and short bars', () => {
    const r = barcodeReport(barcode('ean13', '5901234123457', 0.2, 10), { ...settings, h: 10 });
    expect(r.messages.map((m) => m.text)).toEqual([
      'EAN-13 bars should be 80 to 200% of the standard 0.33 mm (0.264 to 0.66 mm).',
      'Shorter than standard for this bar width. Checkout scanners that read at an angle may struggle.',
    ]);
  });

  it('warns about missing margins, except inside ITF-14 bearer bars', () => {
    const noQuiet = { ...settings, quiet: false, h: 15 };
    expect(barcodeReport(barcode('code39', 'AB', 0.33, 15), noQuiet).messages[0]?.text).toContain(
      'No blank margins',
    );
    expect(
      barcodeReport(barcode('itf14', '15400141288763', 1.016, 32), { ...noQuiet, h: 32 }).messages,
    ).toEqual([]);
  });

  it('flags PNGs too large to draw', () => {
    const r = barcodeReport(barcode('code128', 'A'.repeat(60), 5, 500), {
      ...settings,
      h: 500,
      dpi: 1200,
    });
    expect(r.pngTooBig).toBe(true);
    expect(r.messages.some((m) => m.text.includes('more than some browsers can draw'))).toBe(true);
    expect(r.messages.some((m) => m.text.includes('A QR code may be easier'))).toBe(true);
  });

  it('checks GS1-128 widths and data length', () => {
    const thin = barcodeReport(barcode('gs1128', '(00)106141411234567897', 0.3, 30), {
      ...settings,
      h: 30,
    });
    expect(thin.messages.at(-1)).toEqual({
      kind: 'info',
      text: 'Shipping labels scanned in warehouses need bars of at least 0.495 mm.',
    });
  });

  it('gives EAN and UPC sizes as a share of the standard', () => {
    expect(magnification('upca', 0.264)).toBe('= 80% of the standard size');
    expect(magnification('code128', 0.264)).toBe('');
  });
});
