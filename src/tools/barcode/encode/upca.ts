// UPC-A: an EAN-13 starting with 0, drawn with its first and last digit outside the bars.

import { info, isRejected, type Encoding } from '../types.ts';
import { digitsOnly, withCheck } from './check.ts';
import { eanBits, eanTall } from './ean-common.ts';

export function upca(input: string): Encoding {
  const d = digitsOnly(input, 'UPC-A');
  if (isRejected(d)) return d;
  const c = withCheck(d.s, 11, 'UPC-A');
  if (isRejected(c)) return c;
  return {
    bits: eanBits(c.full),
    tall: eanTall(95, 6, true),
    value: c.full,
    notes: c.added ? [info('Check digit ' + c.full[11] + ' added.')] : [],
    text: { kind: 'upca', s: c.full },
  };
}
