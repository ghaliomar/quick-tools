// EAN-8.

import { info, isRejected, type Encoding } from '../types.ts';
import { digitsOnly, withCheck } from './check.ts';
import { eanBits, eanTall } from './ean-common.ts';

export function ean8(input: string): Encoding {
  const d = digitsOnly(input, 'EAN-8');
  if (isRejected(d)) return d;
  const c = withCheck(d.s, 7, 'EAN-8');
  if (isRejected(c)) return c;
  return {
    bits: eanBits(c.full),
    tall: eanTall(67, 4),
    value: c.full,
    notes: c.added ? [info('Check digit ' + c.full[7] + ' added.')] : [],
    text: { kind: 'ean8', s: c.full },
  };
}
