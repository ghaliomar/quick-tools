// EAN-2 and EAN-5 add-ons for EAN-13, UPC-A and UPC-E.

import { info, isRejected, type Encoding } from '../types.ts';
import { digitBits } from './ean-common.ts';

/** EAN-2 parity by the value mod 4. */
export const EAN2_PARITY = ['LL', 'LG', 'GL', 'GG'] as const;
/** EAN-5 parity by its checksum. */
export const EAN5_PARITY = [
  'GGLLL',
  'GLGLL',
  'GLLGL',
  'GLLLG',
  'LGGLL',
  'LLGGL',
  'LLLGG',
  'LGLGL',
  'LGLLG',
  'LLGLG',
] as const;

/** The EAN-5 checksum that selects its parity. */
export function ean5Checksum(s: string): number {
  const d = (i: number) => Number(s[i]);
  return (3 * (d(0) + d(2) + d(4)) + 9 * (d(1) + d(3))) % 10;
}

/** Modules of a 2- or 5-digit add-on: start pattern 1011, digits separated by 01. */
export function addonBits(s: string): string {
  const parity = s.length === 2 ? EAN2_PARITY[Number(s) % 4] : EAN5_PARITY[ean5Checksum(s)];
  let bits = '1011';
  for (let i = 0; i < s.length; i++) {
    if (i) bits += '01';
    bits += digitBits(parity?.[i] === 'G' ? 'G' : 'L', s[i] ?? '');
  }
  return bits;
}

/** Adds an add-on to an accepted EAN-13, UPC-A or UPC-E, or rejects the add-on. */
export function withAddon(enc: Encoding, addon: string): Encoding {
  if (isRejected(enc) || !addon) return enc;
  const a = addon.replace(/[\s-]/g, '');
  if (!/^\d+$/.test(a) || (a.length !== 2 && a.length !== 5)) {
    return {
      error:
        'An add-on is 2 digits (such as a magazine issue) or 5 digits (such as a book price). “' +
        addon +
        '” isn’t either.',
      field: 'addon',
    };
  }
  const notes = enc.notes.slice();
  if (a.length === 5 && /^97[89]/.test(enc.value)) {
    if (a === '90000') notes.push(info('Add-on 90000: no suggested price.'));
    else if (a[0] === '5') {
      notes.push(
        info('Add-on ' + a + ': US price $' + Number(a.slice(1, 3)) + '.' + a.slice(3) + '.'),
      );
    }
  }
  return { ...enc, addon: { s: a, bits: addonBits(a) }, notes };
}
