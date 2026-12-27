// The formats the page offers, with their quiet zones, standard sizes and text size.

import type { Format } from './types.ts';

export interface FormatSpec {
  name: string;
  /** Quiet zones in modules: left, right. */
  qz: readonly [number, number];
  /** Standard bar width (X-dimension) in mm. */
  x: number;
  /** Standard bar height in mm. */
  h: number;
  /** Font size of the human-readable text, in modules. */
  text: number;
  /** EAN or UPC: digits are laid out under the bars and the guard bars run into them. */
  ean?: boolean;
}

export const FORMATS: Readonly<Record<Format, FormatSpec>> = {
  code128: { name: 'Code 128', qz: [10, 10], x: 0.33, h: 15, text: 9 },
  ean13: { name: 'EAN-13', qz: [11, 7], x: 0.33, h: 22.85, text: 9, ean: true },
  ean8: { name: 'EAN-8', qz: [7, 7], x: 0.33, h: 18.23, text: 9, ean: true },
  upca: { name: 'UPC-A', qz: [9, 9], x: 0.33, h: 22.85, text: 9, ean: true },
  upce: { name: 'UPC-E', qz: [9, 7], x: 0.33, h: 22.85, text: 9, ean: true },
  gs1128: { name: 'GS1-128', qz: [10, 10], x: 0.495, h: 31.75, text: 9 },
  code39: { name: 'Code 39', qz: [10, 10], x: 0.33, h: 15, text: 9 },
  itf14: { name: 'ITF-14', qz: [10, 10], x: 1.016, h: 32, text: 6 },
};

/** The formats in the order the page lists them. */
export const FORMAT_ORDER: readonly Format[] = [
  'code128',
  'gs1128',
  'ean13',
  'ean8',
  'upca',
  'upce',
  'code39',
  'itf14',
];

export function isFormat(value: unknown): value is Format {
  return typeof value === 'string' && (FORMAT_ORDER as readonly string[]).includes(value);
}

/** Formats that take an EAN-2 or EAN-5 add-on. */
export function takesAddon(format: Format): boolean {
  return format === 'ean13' || format === 'upca' || format === 'upce';
}

/** The thinnest bars a format may be printed with on a label (EAN and UPC: 80% of 0.33 mm). */
export function minX(format: Format): number {
  return FORMATS[format].ean
    ? 0.264
    : format === 'itf14'
      ? 0.495
      : format === 'gs1128'
        ? 0.25
        : 0.19;
}
