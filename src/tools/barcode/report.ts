// The info line, the PNG size line and the warnings for one barcode.

import { hexToRgb, luminance, srgbToLinear } from '../../shared/color.ts';
import { FORMATS } from './formats.ts';
import { pngSize, pngTooBig, pxPerModule, type Barcode } from './output.ts';
import { info, warning, type Message } from './types.ts';

/** A number rounded to `d` decimals, without trailing zeros. */
export function fmt(x: number, d: number): string {
  return String(Math.round(x * Math.pow(10, d)) / Math.pow(10, d));
}

/** Whether bars in `fg` scan on `bg`. A transparent background counts as white paper. */
export function colorWarnings(fg: string, bgHex: string, transparent: boolean): Message[] {
  const msgs: Message[] = [];
  const bg = transparent ? '#ffffff' : bgHex;
  const lf = luminance(fg);
  const lb = luminance(bg);
  const ratio = (Math.max(lf, lb) + 0.05) / (Math.min(lf, lb) + 0.05);
  if (!transparent && lf > lb) {
    msgs.push(
      warning(
        'Light bars on a dark background don’t scan on most scanners. Use dark bars on a light background.',
      ),
    );
  } else if (ratio < 3) {
    msgs.push(
      warning(
        'Low contrast between the colors (' +
          ratio.toFixed(1) +
          ':1)' +
          (transparent ? ' on white paper' : '') +
          '. Black on white scans best.',
      ),
    );
  }
  // Most scanners read with red light, so what matters is the difference in the
  // red channel (black on white: 1; red bars, or a green, cyan or mid-gray
  // background: much less). Warn on low relative contrast (red bars on white)
  // or low absolute contrast (dark bars on green).
  const rf = srgbToLinear(hexToRgb(fg)[0]);
  const rb = srgbToLinear(hexToRgb(bg)[0]);
  if (lf <= lb && ((rb > 0 && (rb - rf) / rb < 0.6) || rb - rf < 0.4)) {
    msgs.push(
      warning(
        'Scanners read with red light, and in red light these bars and this background look too alike (red, orange or yellow bars, or a green, blue or gray background). Black or dark blue bars on white are safest.',
      ),
    );
  }
  return msgs;
}

export interface BarcodeReport {
  /** "EAN-13 · 5901234123457 · 37.3 × 25.9 mm including margins". */
  info: string;
  /** "→ 440 × 306 px, 4 px per bar module (prints at 0.339 mm)". */
  pxinfo: string;
  pngTooBig: boolean;
  messages: Message[];
}

export interface ReportSettings {
  /** Bar height in mm. */
  h: number;
  quiet: boolean;
  bearer: boolean;
  dpi: number;
  transparent: boolean;
  /** The background color as set, also when the background is transparent. */
  bgHex: string;
}

/** Notes from the encoder, then the size, color and format warnings. */
export function barcodeReport(b: Barcode, s: ReportSettings): BarcodeReport {
  const { format, enc, lay: L, x } = b;
  const F = FORMATS[format];
  const msgs: Message[] = enc.notes.slice();
  const framed = format === 'itf14' && s.bearer;
  const infoLine =
    F.name +
    ' · ' +
    enc.value +
    (enc.addon ? ' + ' + enc.addon.s : '') +
    ' · ' +
    fmt(L.W * x, 1) +
    ' × ' +
    fmt(L.H * x, 1) +
    ' mm' +
    (s.quiet || framed ? ' including margins' : '');
  const ppm = pxPerModule(x, s.dpi);
  const size = pngSize(L, x, s.dpi);
  const tooBig = pngTooBig(size);
  if (tooBig) {
    msgs.push(
      warning(
        'At ' +
          s.dpi +
          ' dpi the PNG would be ' +
          size.width +
          ' × ' +
          size.height +
          ' px, more than some browsers can draw. Use SVG or PDF, or a lower PNG resolution.',
      ),
    );
  }
  const printed = (ppm / s.dpi) * 25.4;
  const pxinfo =
    '→ ' +
    size.width +
    ' × ' +
    size.height +
    ' px, ' +
    ppm +
    ' px per bar module' +
    (Math.abs(printed - x) > 0.005 ? ' (prints at ' + fmt(printed, 3) + ' mm)' : '');

  msgs.push(...colorWarnings(b.fg, s.bgHex, s.transparent));
  if (!s.quiet && !framed) {
    msgs.push(
      warning(
        'No blank margins. Leave at least ' +
          fmt(F.qz[0] * x, 1) +
          ' mm of empty space on each side wherever you place it.',
      ),
    );
  }
  if (F.ean) {
    const pct = (x / 0.33) * 100;
    if (pct < 80 || pct > 200) {
      msgs.push(
        warning(F.name + ' bars should be 80–200% of the standard 0.33 mm (0.264 to 0.66 mm).'),
      );
    }
    if (s.h < F.h * (x / 0.33) * 0.8) {
      msgs.push(
        warning(
          'Shorter than standard for this bar width. Checkout scanners that read at an angle may struggle.',
        ),
      );
    }
  }
  if (format === 'itf14' && (x < 0.495 || x > 1.016)) {
    msgs.push(
      warning(
        'ITF-14 bars should be 0.495 to 1.016 mm wide (GS1). Carton scanners may not read other sizes.',
      ),
    );
  }
  if (format === 'gs1128') {
    const chars = enc.dataChars ?? 0;
    if (chars > 48) {
      msgs.push(
        warning(
          'GS1-128 allows at most 48 data characters (AIs and separators included); this has ' +
            chars +
            '. Split the data over two barcodes.',
        ),
      );
    }
    if (L.W * x > 165) {
      msgs.push(
        warning(
          'GS1-128 symbols should be at most 165 mm wide; this one is ' +
            fmt(L.W * x, 1) +
            ' mm. Use thinner bars or split the data.',
        ),
      );
    }
    if (x < 0.25 || x > 1.016) {
      msgs.push(
        warning('GS1-128 bars are 0.25 to 1.016 mm wide (0.495 mm or more on shipping labels).'),
      );
    } else if (x < 0.495) {
      msgs.push(info('Shipping labels scanned in warehouses need bars of at least 0.495 mm.'));
    }
  }
  if (x < 0.19)
    msgs.push(warning('Bars this thin need a high-resolution printer and a close scan.'));
  if (format === 'code128' && (enc.symbols ?? 0) > 50) {
    msgs.push(warning('That’s a long code. A QR code may be easier to scan for this much text.'));
  }
  return { info: infoLine, pxinfo, pngTooBig: tooBig, messages: msgs };
}

/** For EAN and UPC, the bar width as a share of the standard 0.33 mm. */
export function magnification(format: keyof typeof FORMATS, x: number): string {
  return FORMATS[format].ean ? '= ' + Math.round((x / 0.33) * 100) + '% of the standard size' : '';
}
