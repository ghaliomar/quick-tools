// EAN-13, with ISBN-10 conversion and a hint for UPC-A codes typed without their leading 0.

import { info, isRejected, type Encoded, type Encoding, type Message } from '../types.ts';
import { digitsOnly, gs1Check, withCheck } from './check.ts';
import { eanBits, eanTall } from './ean-common.ts';

/** Parity of the left six digits, set by the first digit (which is not drawn as bars). */
export const EAN13_PARITY = [
  'LLLLLL',
  'LLGLGG',
  'LLGGLG',
  'LLGGGL',
  'LGLLGG',
  'LGGLLG',
  'LGGGLL',
  'LGLGLG',
  'LGLGGL',
  'LGGLGL',
] as const;

/** The modules of a full 13-digit EAN-13. */
export function ean13Bits(full: string): string {
  return eanBits(full.slice(1), EAN13_PARITY[Number(full[0])]);
}

function result(full: string, notes: Message[]): Encoded {
  return {
    bits: ean13Bits(full),
    tall: eanTall(95, 6),
    value: full,
    notes,
    text: { kind: 'ean13', s: full },
  };
}

export function ean13(input: string): Encoding {
  const notes: Message[] = [];
  const raw = input.replace(/[\s-]/g, '');
  if (/^\d{9}[\dXx]$/.test(raw)) {
    // ISBN-10: becomes 978 + the first nine digits + a new check digit.
    let sum = 0;
    for (let i = 0; i < 10; i++) {
      const ch = raw[i] ?? '0';
      sum += (10 - i) * (ch === 'X' || ch === 'x' ? 10 : Number(ch));
    }
    let full = '978' + raw.slice(0, 9);
    full += gs1Check(full);
    notes.push(
      info(
        'ISBN-10 ' +
          raw.toUpperCase() +
          ' converted to its EAN-13 form, ' +
          full +
          '.' +
          (sum % 11 ? ' Its own check digit looks wrong, so double-check the ISBN.' : ''),
      ),
    );
    return result(full, notes);
  }
  const d = digitsOnly(input, 'EAN-13');
  if (isRejected(d)) return d;
  const c = withCheck(d.s, 12, 'EAN-13');
  if (isRejected(c)) return c;
  if (c.added) notes.push(info('Check digit ' + c.full[12] + ' added.'));
  // 12 digits ending in a valid UPC-A check digit may be a UPC-A code, whose
  // EAN-13 form is 0 + the 12 digits; read as 12 EAN-13 data digits they would
  // be a different product code. About 1 in 10 arbitrary inputs pass that check
  // by chance, so this is a note, not a warning, and it is skipped for the
  // ISBN and ISSN prefixes (977 to 979), which are never UPC-A codes.
  if (c.added && !/^97[789]/.test(d.s) && gs1Check(d.s.slice(0, 11)) === Number(d.s[11])) {
    notes.push(
      info(
        'If these 12 digits are a UPC-A code (US and Canadian products), its EAN-13 form is 0' +
          d.s +
          '.',
        '0' + d.s,
      ),
    );
  }
  if (/^97[89]/.test(c.full)) notes.push(info('This is an ISBN (books).'));
  return result(c.full, notes);
}
