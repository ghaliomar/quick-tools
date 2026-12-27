// Page state, the saved form of it, and what the settings mean for the exports.

import { contrastRatio, luminance, validHex } from '../../shared/color.ts';
import { parseHash } from '../../shared/hash.ts';
import type {
  Drawing,
  DrawingPdfOptions,
  EpsOptions,
  PngOptions,
  SvgOptions,
} from '../../shared/export/index.ts';
import { qrEccLevels, type QrEcc, type QrSymbol } from './encode.ts';
import { emptyContent, qrTabs, type QrContent, type QrTab, type WifiSecurity } from './payload.ts';

export type PrintUnit = 'in' | 'cm' | 'mm';

export const pngSizes = [256, 512, 1024, 2048, 4096] as const;

export const printUnits: readonly PrintUnit[] = ['in', 'cm', 'mm'];

const pointsPer: Record<PrintUnit, number> = { in: 72, cm: 72 / 2.54, mm: 72 / 25.4 };

/** The largest print size in each unit: 200 in (14,400 points), the largest page Acrobat opens. */
const maxPrintSizes: Record<PrintUnit, number> = { in: 200, cm: 508, mm: 5080 };

export function maxPrintSize(unit: PrintUnit): number {
  return maxPrintSizes[unit];
}

export const MAX_BORDER = 20;

export interface QrState {
  tab: QrTab;
  ecc: QrEcc;
  content: QrContent;
  /** Quiet zone in modules, 0 to 20. */
  border: number;
  fg: string;
  bg: string;
  transparent: boolean;
  /** Requested PNG width in pixels. */
  px: number;
  /** Width of the PDF and EPS page, quiet zone included. */
  printSize: number;
  printUnit: PrintUnit;
  /** Show the text version for dark backgrounds. */
  textDark: boolean;
}

export const defaultState: QrState = {
  tab: 'text',
  ecc: 'M',
  content: emptyContent,
  border: 4,
  fg: '#000000',
  bg: '#ffffff',
  transparent: false,
  px: 1024,
  printSize: 2,
  printUnit: 'in',
  textDark: false,
};

/**
 * The state as stored under `quick-tools:qr`, the shape the page has always
 * used: the tab, the level and the form fields by element id, with text, select
 * and number fields as strings and check boxes as booleans. The Wi-Fi password
 * is never stored.
 */
export interface SavedQr {
  tab: QrTab;
  ecc: QrEcc;
  fields: Record<string, string | boolean>;
}

const textFields = [
  'text',
  'ssid',
  'first',
  'last',
  'cphone',
  'cemail',
  'org',
  'jobtitle',
  'website',
  'mailto',
  'subject',
  'body',
  'tel',
  'smsto',
  'smsbody',
] as const satisfies readonly (keyof QrContent)[];

export function toSaved(s: QrState): SavedQr {
  const fields: Record<string, string | boolean> = {};
  for (const key of textFields) fields[key] = s.content[key];
  Object.assign(fields, {
    security: s.content.security,
    hidden: s.content.hidden,
    border: String(s.border),
    fg: s.fg,
    bg: s.bg,
    transparent: s.transparent,
    px: String(s.px),
    printsize: String(s.printSize),
    printunit: s.printUnit,
    textdark: s.textDark,
  });
  return { tab: s.tab, ecc: s.ecc, fields };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function oneOf<T extends string | number>(list: readonly T[], value: unknown, fallback: T): T {
  return list.find((item) => String(item) === String(value)) ?? fallback;
}

/** A border as the page reads it: an integer from 0 to 20, with anything else as 0. */
export function readBorder(value: unknown): number {
  const n = parseInt(String(value), 10) || 0;
  return Math.max(0, Math.min(MAX_BORDER, n));
}

/**
 * A print size as the page reads it: a positive number, otherwise 2, and at
 * most the largest size for the unit.
 */
export function readPrintSize(value: unknown, unit: PrintUnit = 'in'): number {
  const n = parseFloat(String(value));
  return n > 0 ? Math.min(n, maxPrintSize(unit)) : defaultState.printSize;
}

/**
 * Reads stored state. Unknown or broken values fall back to the defaults one by
 * one, so an old or edited entry still loads what it can.
 */
export function parseSaved(value: unknown): QrState | undefined {
  if (!isRecord(value)) return undefined;
  const f = isRecord(value.fields) ? value.fields : {};
  const text = (key: string, fallback: string) =>
    typeof f[key] === 'string' ? f[key] : f[key] === undefined ? fallback : String(f[key]);
  const flag = (key: string, fallback: boolean) =>
    f[key] === undefined ? fallback : Boolean(f[key]);
  const content: QrContent = { ...emptyContent };
  for (const key of textFields) content[key] = text(key, '');
  content.security = oneOf<WifiSecurity>(['WPA', 'WEP', 'nopass'], f.security, 'WPA');
  content.hidden = flag('hidden', false);
  return {
    tab: oneOf(qrTabs, value.tab, 'text'),
    ecc: oneOf(qrEccLevels, value.ecc, 'M'),
    content,
    border: f.border === undefined ? defaultState.border : readBorder(f.border),
    fg: validHex(text('fg', '')) ?? defaultState.fg,
    bg: validHex(text('bg', '')) ?? defaultState.bg,
    transparent: flag('transparent', false),
    px: Number(oneOf(pngSizes.map(String), f.px, String(defaultState.px))),
    printSize: readPrintSize(text('printsize', '2'), oneOf(printUnits, f.printunit, 'in')),
    printUnit: oneOf(printUnits, f.printunit, 'in'),
    textDark: flag('textdark', false),
  };
}

/** Pixels per module for the PNG: the requested width over the modules, rounded, at least 1. */
export function pngScale(modules: number, px: number): number {
  return Math.max(1, Math.round(px / modules));
}

/** The print size in PostScript points, read as `readPrintSize` does. */
export function printPoints(size: number, unit: PrintUnit): number {
  return readPrintSize(size, unit) * pointsPer[unit];
}

const PRODUCER = 'quick-tools QR Code Generator';

/** The drawing and exporter options for the files, as the page has always written them. */
export interface QrExport {
  drawing: Drawing;
  svg: SvgOptions;
  pdf: Omit<DrawingPdfOptions, 'measure'>;
  eps: EpsOptions;
  png: PngOptions;
}

export function exportOptions(drawing: Drawing, s: QrState): QrExport {
  const n = drawing.width;
  const scale = pngScale(n, s.px);
  const points = printPoints(s.printSize, s.printUnit);
  return {
    drawing,
    svg: {
      width: String(n * scale),
      height: String(n * scale),
      crispEdges: 'svg',
      pathSeparator: ',',
    },
    pdf: { producer: PRODUCER, scale: points / n, pageWidth: points, pageHeight: points },
    eps: { creator: PRODUCER, scale: points / n, pageWidth: points, pageHeight: points },
    png: { scale },
  };
}

/** Facts about a code: version, size, level used and bytes. */
export function infoLine(symbol: QrSymbol, asked: QrEcc, bytes: number): string {
  return (
    `Version ${symbol.version} · ${symbol.size} × ${symbol.size} modules · ` +
    `error correction ${symbol.ecc}` +
    (symbol.ecc !== asked ? ` (raised from ${asked} at no size cost)` : '') +
    ` · ${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`
  );
}

export interface ColorWarnings {
  /** About the foreground: light on dark, or too light for a transparent background. */
  fg?: string;
  /** About the pair: too little contrast. */
  bg?: string;
}

/**
 * Warnings about colors that may not scan. Codes are read as dark on light,
 * and a transparent background is assumed to sit on white.
 */
export function colorWarnings(fg: string, bg: string, transparent: boolean): ColorWarnings {
  const back = transparent ? '#ffffff' : bg;
  const ratio = contrastRatio(fg, back);
  const out: ColorWarnings = {};
  if (transparent) {
    if (ratio < 3) out.fg = 'This color is light; on a light page the code may not scan.';
    return out;
  }
  if (luminance(fg) > luminance(bg)) {
    out.fg = 'Some apps cannot read light codes on a dark background.';
  }
  if (ratio < 3) {
    out.bg = `Low contrast (${ratio.toFixed(1)}:1). Use at least 3:1, ideally much more.`;
  }
  return out;
}

/** A note about a quiet zone narrower than the standard 4 modules, or undefined. */
export function borderWarning(border: number): string | undefined {
  if (border === 0) return 'No quiet zone. Leave a blank margin around the code wherever it goes.';
  if (border < 4) return 'The standard is 4 modules; some readers need it.';
  return undefined;
}

/** The hash key of share links: `#text=` and the text, which runs to the end of the hash. */
export const SHARE_KEY = 'text';

/**
 * The text of a share link, or undefined when the hash is not one. As on the
 * old page, only a hash that starts with `#text=` counts; the text runs to the
 * end of the hash, `&` included.
 */
export function sharedText(hash: string): string | undefined {
  if (!hash.startsWith(`#${SHARE_KEY}=`)) return undefined;
  return parseHash(hash, { rest: SHARE_KEY })[SHARE_KEY];
}

/**
 * The state with a share link's text in the Text tab, or the state as it is
 * when there is none. A share link wins over saved text.
 */
export function withSharedText(s: QrState, text: string | undefined): QrState {
  if (text === undefined) return s;
  return { ...s, tab: 'text', content: { ...s.content, text } };
}
