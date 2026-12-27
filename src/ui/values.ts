export interface NumberLimits {
  min?: number;
  max?: number;
  /** Values snap to multiples of `step` counted from `min` (or 0). */
  step?: number;
}

/**
 * Reads a number typed into a field and fits it to the limits. Returns null
 * when the text is not a number. Accepts a comma as the decimal separator.
 */
export function parseNumber(text: string, limits: NumberLimits = {}): number | null {
  const trimmed = text.trim().replace(',', '.');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(trimmed)) return null;
  return fitNumber(Number(trimmed), limits);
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
    const decimals = (String(step).split('.')[1] ?? '').length;
    result = Number(result.toFixed(decimals));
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
