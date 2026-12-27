// Pieces the numeric encoders share: the GS1 check digit, digit input and module strings.

import type { Rejected } from '../types.ts';

/** GS1 check digit: weights 3, 1, 3, ... starting from the rightmost data digit. */
export function gs1Check(digits: string): number {
  let sum = 0;
  for (let i = digits.length - 1, w = 3; i >= 0; i--, w = 4 - w) sum += Number(digits[i]) * w;
  return (10 - (sum % 10)) % 10;
}

/** Element widths (bar, space, bar, ...) as a module string. */
export function widthsToBits(widths: readonly number[]): string {
  let bits = '';
  widths.forEach((w, i) => {
    bits += (i % 2 ? '0' : '1').repeat(w);
  });
  return bits;
}

/** The digits of `input` with spaces and hyphens removed, or an error. */
export function digitsOnly(input: string, name: string): { s: string } | Rejected {
  const s = input.replace(/[\s-]/g, '');
  if (!s) return { error: 'Type the digits to encode.' };
  if (!/^\d+$/.test(s)) return { error: name + ' holds digits only.' };
  return { s };
}

/**
 * Data with or without its check digit. Returns the full value (and whether the
 * check digit was added), or an error with the corrected value as the fix.
 */
export function withCheck(
  s: string,
  dataLen: number,
  name: string,
): { full: string; added: boolean } | Rejected {
  if (s.length === dataLen) return { full: s + gs1Check(s), added: true };
  if (s.length === dataLen + 1) {
    const want = gs1Check(s.slice(0, dataLen));
    if (Number(s[dataLen]) !== want) {
      return {
        error:
          'The check digit (the last one) should be ' +
          want +
          ', not ' +
          s[dataLen] +
          '. A scanner would reject this code.',
        fix: s.slice(0, dataLen) + want,
      };
    }
    return { full: s, added: false };
  }
  return {
    error:
      name +
      ' needs ' +
      dataLen +
      ' digits, or ' +
      (dataLen + 1) +
      ' with the check digit. This value has ' +
      s.length +
      '.',
  };
}
