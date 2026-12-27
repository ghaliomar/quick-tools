// ITF-14: Interleaved 2 of 5 for a GTIN-14, with optional bearer bars.

import { info, isRejected, type Encoding } from '../types.ts';
import { digitsOnly, widthsToBits, withCheck } from './check.ts';
import { WIDE } from './code39.ts';

/** Five elements per digit, 1 for wide. */
export const I25 = [
  '00110',
  '10001',
  '01001',
  '11000',
  '00101',
  '10100',
  '01100',
  '00011',
  '10010',
  '01010',
] as const;

/** Modules for a 14-digit value: start, digit pairs (bars, then spaces), stop. */
export function itfBits(digits: string): string {
  const widths = [1, 1, 1, 1]; // start: narrow bar, space, bar, space
  for (let i = 0; i < digits.length; i += 2) {
    const bars = I25[Number(digits[i])] ?? '';
    const spaces = I25[Number(digits[i + 1])] ?? '';
    for (let k = 0; k < 5; k++)
      widths.push(bars[k] === '1' ? WIDE : 1, spaces[k] === '1' ? WIDE : 1);
  }
  widths.push(WIDE, 1, 1); // stop: wide bar, narrow space, narrow bar
  return widthsToBits(widths);
}

export function itf14(input: string): Encoding {
  const d = digitsOnly(input, 'ITF-14');
  if (isRejected(d)) return d;
  const c = withCheck(d.s, 13, 'ITF-14');
  if (isRejected(c)) return c;
  const v = c.full;
  return {
    bits: itfBits(v),
    value: v,
    bearer: true,
    notes: c.added ? [info('Check digit ' + v[13] + ' added.')] : [],
    text: {
      kind: 'center',
      s: [v.slice(0, 1), v.slice(1, 3), v.slice(3, 8), v.slice(8, 13), v.slice(13)].join(' '),
    },
  };
}
