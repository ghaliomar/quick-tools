// Number formatting shared by the SVG, PDF and EPS writers.

import { hexToRgb } from '../color.ts';

/** A number rounded to 4 decimals and written without trailing zeros. */
export function num(x: number): string {
  return String(Math.round(x * 10000) / 10000);
}

/** A `#rrggbb` color as three numbers from 0 to 1, as PDF `rg` and PostScript `setrgbcolor` take. */
export function rgbTriple(hex: string): string {
  return hexToRgb(hex)
    .map((v) => num(v / 255))
    .join(' ');
}
