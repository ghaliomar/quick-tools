// sRGB colors written as `#rrggbb`.

export type Rgb = [r: number, g: number, b: number];

/** The color in lower case when it is exactly `#` and six hex digits, otherwise null. */
export function validHex(hex: string): string | null {
  return /^#[0-9a-f]{6}$/i.test(hex) ? hex.toLowerCase() : null;
}

/**
 * Reads a hex color as typed: `#abc`, `abc`, `#aabbcc` or `aabbcc`, in any
 * case. Returns it as lowercase `#rrggbb`, or null when it is not a color.
 */
export function normalizeHex(text: string): string | null {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim());
  if (!match?.[1]) return null;
  const digits = match[1].toLowerCase();
  if (digits.length === 6) return `#${digits}`;
  return `#${[...digits].map((digit) => digit + digit).join('')}`;
}

/**
 * Red, green and blue (0 to 255) of a `#rrggbb` color. The input is not
 * checked; run it through `validHex` first. Anything else gives a result that
 * means nothing (an invalid color reads as black).
 */
export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** A channel value (0 to 255) converted to linear light (0 to 1). */
export function srgbToLinear(value: number): number {
  const v = value / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

/** Relative luminance (0 for black, 1 for white) as WCAG defines it. */
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(srgbToLinear) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colors, from 1 (none) to 21 (black on white). */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
