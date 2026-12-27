export interface NumberLimits {
  min?: number;
  max?: number;
  /** Values snap to multiples of `step` counted from `min` (or 0). */
  step?: number;
}

/**
 * Reads a number as typed, without fitting it to any limits. Returns null when
 * the text is not a number. A comma is read as the decimal separator, except
 * when `step` is 1 or more: then "1,024" could be a thousands separator, so
 * text with a comma is rejected.
 */
export function readNumber(text: string, step?: number): number | null {
  const trimmed = text.trim();
  if (trimmed.includes(',') && step !== undefined && step >= 1) return null;
  const normalized = trimmed.replace(',', '.');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(normalized)) return null;
  return Number(normalized);
}

/** Reads a number as `readNumber` does and fits it to the limits. */
export function parseNumber(text: string, limits: NumberLimits = {}): number | null {
  const value = readNumber(text, limits.step);
  return value === null ? null : fitNumber(value, limits);
}

/** Number of digits after the decimal point, also for numbers such as 1e-7. */
export function decimalPlaces(value: number): number {
  const [mantissa = '', exponent = '0'] = String(value).toLowerCase().split('e');
  const fraction = (mantissa.split('.')[1] ?? '').length;
  return Math.max(0, fraction - Number(exponent));
}

/** Clamps a number to `min` and `max` and snaps it to `step`. */
export function fitNumber(value: number, { min, max, step }: NumberLimits = {}): number {
  let result = value;
  if (step !== undefined && step > 0) {
    const origin = min ?? 0;
    // Rounding the quotient first keeps 2.675 / 0.05 (53.49999...) from rounding down.
    const steps = Math.round(Number(((result - origin) / step).toFixed(9)));
    result = origin + steps * step;
    // Remove floating point noise such as 0.30000000000000004.
    const decimals = Math.max(decimalPlaces(step), decimalPlaces(origin));
    result = Number(result.toFixed(Math.min(decimals, 100)));
  }
  if (min !== undefined && result < min) result = min;
  if (max !== undefined && result > max) result = max;
  return result;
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
