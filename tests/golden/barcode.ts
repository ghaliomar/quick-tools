// Barcode Generator: the inputs recorded in tests/golden/barcode/, and how an SVG is read.

export type BarcodeFormat =
  'code128' | 'gs1128' | 'ean13' | 'ean8' | 'upca' | 'upce' | 'code39' | 'itf14';

export interface BarcodeCase {
  id: string;
  format: BarcodeFormat;
  data: string;
  /** EAN-2 or EAN-5 add-on (EAN-13, UPC-A and UPC-E only). */
  addon?: string;
  /** Code 39 check character. */
  c39check?: boolean;
  /** ITF-14 bearer bars; on by default. */
  bearer?: boolean;
  /** The page shows an error instead of a barcode. */
  rejected?: boolean;
}

export const barcodeCases: readonly BarcodeCase[] = [
  // Code 128: the shortest mix of code sets A, B and C is chosen.
  { id: 'code128-example', format: 'code128', data: 'ABC-12345' },
  { id: 'code128-text', format: 'code128', data: 'Hello, World!' },
  { id: 'code128-digits', format: 'code128', data: '1234567890' },
  { id: 'code128-odd-digits', format: 'code128', data: '123456789' },
  { id: 'code128-mixed', format: 'code128', data: 'AB12345678cd90' },
  { id: 'code128-spaces', format: 'code128', data: '  x y  ' },
  { id: 'code128-non-ascii', format: 'code128', data: 'café', rejected: true },
  // GS1-128 with application identifiers.
  { id: 'gs1128-example', format: 'gs1128', data: '(01)09501101530003(17)261231(10)ABC123' },
  { id: 'gs1128-sscc', format: 'gs1128', data: '(00)106141411234567897' },
  {
    id: 'gs1128-weight-serial',
    format: 'gs1128',
    data: '(01)09501101530003(3103)000525(15)270100(21)XYZ-9',
  },
  { id: 'gs1128-spaces', format: 'gs1128', data: ' (01) 09501101530003 (10) LOT7 ' },
  { id: 'gs1128-content-count', format: 'gs1128', data: '(02)09501101530003(37)24' },
  { id: 'gs1128-bad-check', format: 'gs1128', data: '(01)09501101530004(10)A', rejected: true },
  { id: 'gs1128-bad-date', format: 'gs1128', data: '(01)09501101530003(17)261332', rejected: true },
  { id: 'gs1128-unknown-ai', format: 'gs1128', data: '(01)09501101530003(23)1', rejected: true },
  { id: 'gs1128-no-ai', format: 'gs1128', data: '0950110153000', rejected: true },
  // EAN-13, including prefix 6 (first digit sets the parity of the left half) and ISBNs.
  { id: 'ean13-add-check', format: 'ean13', data: '590123412345' },
  { id: 'ean13-full', format: 'ean13', data: '5901234123457' },
  { id: 'ean13-prefix6', format: 'ean13', data: '6291041500213' },
  { id: 'ean13-prefix6-add-check', format: 'ean13', data: '693123456789' },
  { id: 'ean13-hyphens', format: 'ean13', data: '400-6381-33393-1' },
  { id: 'ean13-upca-hint', format: 'ean13', data: '036000291452' },
  { id: 'ean13-isbn13', format: 'ean13', data: '978-0-306-40615-7' },
  { id: 'ean13-isbn10', format: 'ean13', data: '0-306-40615-2' },
  { id: 'ean13-isbn10-x', format: 'ean13', data: '080442957X' },
  { id: 'ean13-bad-check', format: 'ean13', data: '5901234123450', rejected: true },
  { id: 'ean13-too-short', format: 'ean13', data: '12345', rejected: true },
  { id: 'ean13-letters', format: 'ean13', data: '59012341234a', rejected: true },
  { id: 'ean13-addon2', format: 'ean13', data: '977123456700', addon: '05' },
  { id: 'ean13-addon5-price', format: 'ean13', data: '9780306406157', addon: '51995' },
  { id: 'ean13-addon5-no-price', format: 'ean13', data: '9780306406157', addon: '90000' },
  { id: 'ean13-addon-bad', format: 'ean13', data: '5901234123457', addon: '123', rejected: true },
  // EAN-8.
  { id: 'ean8-add-check', format: 'ean8', data: '9638507' },
  { id: 'ean8-full', format: 'ean8', data: '96385074' },
  { id: 'ean8-bad-check', format: 'ean8', data: '96385070', rejected: true },
  // UPC-A.
  { id: 'upca-add-check', format: 'upca', data: '03600029145' },
  { id: 'upca-full', format: 'upca', data: '036000291452' },
  { id: 'upca-addon2', format: 'upca', data: '036000291452', addon: '12' },
  { id: 'upca-addon5', format: 'upca', data: '036000291452', addon: '54321' },
  { id: 'upca-bad-check', format: 'upca', data: '036000291453', rejected: true },
  // UPC-E and its expansion to UPC-A (the last digit says where the zeros go).
  { id: 'upce-example', format: 'upce', data: '0425261' },
  { id: 'upce-six', format: 'upce', data: '425261' },
  { id: 'upce-full', format: 'upce', data: '04252614' },
  { id: 'upce-last0', format: 'upce', data: '0123450' },
  { id: 'upce-last3', format: 'upce', data: '0123453' },
  { id: 'upce-last4', format: 'upce', data: '0123414' },
  { id: 'upce-last5', format: 'upce', data: '0123455' },
  { id: 'upce-from-upca', format: 'upce', data: '0 12345 00006 5' },
  { id: 'upce-ns1', format: 'upce', data: '1425261' },
  { id: 'upce-addon5', format: 'upce', data: '0425261', addon: '12345' },
  { id: 'upce-not-canonical', format: 'upce', data: '0120003', rejected: true },
  { id: 'upce-bad-check', format: 'upce', data: '04252610', rejected: true },
  { id: 'upce-upca-cannot-shorten', format: 'upce', data: '036000291452', rejected: true },
  // Code 39.
  { id: 'code39-example', format: 'code39', data: 'CODE 39' },
  { id: 'code39-symbols', format: 'code39', data: 'A-1.2 $/+%' },
  { id: 'code39-lowercase', format: 'code39', data: 'code-39' },
  { id: 'code39-check', format: 'code39', data: 'CODE39', c39check: true },
  { id: 'code39-bad-char', format: 'code39', data: 'A*B', rejected: true },
  // ITF-14.
  { id: 'itf14-add-check', format: 'itf14', data: '1540014128876' },
  { id: 'itf14-full', format: 'itf14', data: '15400141288763' },
  { id: 'itf14-no-bearer', format: 'itf14', data: '15400141288763', bearer: false },
  { id: 'itf14-bad-check', format: 'itf14', data: '15400141288760', rejected: true },
];

export interface SvgGeometry {
  viewBox: string;
  width: string | null;
  height: string | null;
  /** Filled rectangles as [x, y, width, height]. */
  rects: number[][];
  texts: { x: number; y: number; size: number; anchor: string; text: string }[];
}

/**
 * The drawing in a barcode SVG from the page, independent of how the markup is written: the
 * bars from the path (each `M x y h w v h h -w z`) and the human-readable text. A port can
 * compare its own SVG with a golden one through this when its markup differs.
 */
export function barcodeSvgGeometry(svg: string): SvgGeometry {
  const attr = (tag: string, name: string) =>
    new RegExp(`<${tag}\\b[^>]*\\s${name}="([^"]*)"`).exec(svg)?.[1] ?? null;
  const d = attr('path', 'd') ?? '';
  const rects = Array.from(
    d.matchAll(/M(-?[\d.]+) (-?[\d.]+)h(-?[\d.]+)v(-?[\d.]+)h-?[\d.]+z/g),
    (m) => m.slice(1, 5).map(Number),
  );
  const texts = Array.from(svg.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g), (m) => {
    const a = (name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(m[1] ?? '')?.[1] ?? '';
    return {
      x: Number(a('x')),
      y: Number(a('y')),
      size: Number(a('font-size')),
      anchor: a('text-anchor'),
      text: (m[2] ?? '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&'),
    };
  });
  return {
    viewBox: attr('svg', 'viewBox') ?? '',
    width: attr('svg', 'width'),
    height: attr('svg', 'height'),
    rects,
    texts,
  };
}

/** The `encoding` of a file in tests/golden/barcode/: what the encoder returned. */
export type BarcodeEncoding =
  | { error: string; fix: string | null }
  | {
      value: string;
      bits: string;
      tall: string | null;
      addon: { digits: string; bits: string } | null;
      text: { kind: string; s: string };
      upca: string | null;
      symbols: number | null;
      dataChars: number | null;
    };

/**
 * What a port must reproduce for a barcode case: the encoding (for rejected input only that it
 * is rejected and the suggested fix, not the message) and the drawing in the SVG. Messages,
 * the info line and the SVG markup are page text and may change.
 */
export function barcodeFacts(encoding: BarcodeEncoding, svg: string | null) {
  if ('error' in encoding) return { rejected: true, fix: encoding.fix };
  return { encoding, geometry: svg === null ? null : barcodeSvgGeometry(svg) };
}
