// UPC-E: a zero-suppressed UPC-A. Six digits stand for an 11-digit UPC-A
// (without its check digit), and the last of them says where the zeros go.

import { info, isRejected, warning, type Encoding, type Message } from '../types.ts';
import { digitsOnly, gs1Check, withCheck } from './check.ts';
import { digitBits } from './ean-common.ts';

/**
 * Parity of the six digits by check digit for number system 0 (E = even = G,
 * O = odd = L). Number system 1 uses the opposite parities.
 */
export const UPCE_PARITY = [
  'EEEOOO',
  'EEOEOO',
  'EEOOEO',
  'EEOOOE',
  'EOEEOO',
  'EOOEEO',
  'EOOOEE',
  'EOEOEO',
  'EOEOOE',
  'EOOEOE',
] as const;

const at = (s: string, i: number) => s[i] ?? '';

/** The 11-digit UPC-A (no check digit) for a number system and six UPC-E digits. */
export function upceToUpca(ns: string, d: string): string {
  const last = Number(d[5]);
  if (last <= 2) return ns + at(d, 0) + at(d, 1) + at(d, 5) + '0000' + d.slice(2, 5);
  if (last === 3) return ns + d.slice(0, 3) + '00000' + d.slice(3, 5);
  if (last === 4) return ns + d.slice(0, 4) + '00000' + at(d, 4);
  return ns + d.slice(0, 5) + '0000' + at(d, 5);
}

/**
 * The six UPC-E digits for an 11-digit UPC-A (number system 0 or 1), or null
 * when it cannot be shortened. Each UPC-A has one standard UPC-E form.
 */
export function upcaToUpce(a: string): string | null {
  const ns = at(a, 0);
  const m = a.slice(1, 6);
  const p = a.slice(6, 11);
  const tries: string[] = [];
  if (ns !== '0' && ns !== '1') return null;
  if (m.slice(3) === '00' && at(m, 2) <= '2' && p.slice(0, 2) === '00') {
    tries.push(m.slice(0, 2) + p.slice(2, 5) + at(m, 2));
  }
  if (m.slice(3) === '00' && p.slice(0, 3) === '000')
    tries.push(m.slice(0, 3) + p.slice(3, 5) + '3');
  if (at(m, 4) === '0' && p.slice(0, 4) === '0000') tries.push(m.slice(0, 4) + at(p, 4) + '4');
  if (p.slice(0, 4) === '0000' && at(p, 4) >= '5') tries.push(m + at(p, 4));
  return tries.find((t) => upceToUpca(ns, t) === a) ?? null;
}

export function upce(input: string): Encoding {
  const d = digitsOnly(input, 'UPC-E');
  if (isRejected(d)) return d;
  const s = d.s;
  const notes: Message[] = [];
  let ns: string;
  let six: string;
  let check: string | undefined;
  let fromA: string | null = null;
  if (s.length === 6) {
    ns = '0';
    six = s;
  } else if (s.length === 7 || s.length === 8) {
    ns = at(s, 0);
    six = s.slice(1, 7);
    if (s.length === 8) check = s[7];
  } else if (s.length === 11 || s.length === 12) {
    if (s[0] !== '0' && s[0] !== '1') {
      return {
        error:
          'Only UPC-A codes starting with 0 or 1 can be shortened to UPC-E. Use the UPC-A format for ' +
          s +
          '.',
      };
    }
    const c = withCheck(s, 11, 'UPC-A');
    if (isRejected(c)) return c;
    const shortened = upcaToUpce(c.full.slice(0, 11));
    if (!shortened) {
      return {
        error:
          'UPC-A ' +
          c.full +
          ' can’t be shortened to UPC-E: only codes with the zeros in particular places can (for example 0 12345 00006 5). Use the UPC-A format for it.',
      };
    }
    six = shortened;
    ns = at(s, 0);
    check = c.full[11];
    fromA = c.full;
  } else {
    return {
      error:
        'UPC-E needs 6 digits, 7 starting with its number system (0 or 1), or all 8 with the check digit; a 12-digit UPC-A that can be shortened works too. This value has ' +
        s.length +
        '.',
    };
  }
  if (ns !== '0' && ns !== '1') {
    return {
      error: 'A UPC-E code starts with its number system, 0 or 1. This one starts with ' + ns + '.',
    };
  }
  const a11 = upceToUpca(ns, six);
  const want = gs1Check(a11);
  // Each UPC-A has one standard UPC-E form (a last digit of 3 needs a third
  // digit of 3 to 9, since 0 to 2 there belongs to the "ends in 0 to 2" form);
  // scanners may reject the others.
  const canonical = upcaToUpce(a11);
  if (canonical !== six) {
    return {
      error:
        'This isn’t a standard UPC-E: the same product (UPC-A ' +
        a11 +
        want +
        ') is written ' +
        ns +
        canonical +
        want +
        ', and scanners may reject other forms.',
      fix: ns + canonical + want,
    };
  }
  if (check !== undefined && Number(check) !== want) {
    return {
      error:
        'The check digit (the last one) should be ' +
        want +
        ', not ' +
        check +
        '. A scanner would reject this code.',
      fix: ns + six + want,
    };
  }
  const full = ns + six + want;
  if (ns === '1') {
    notes.push(
      warning(
        'GS1 uses UPC-E only for codes starting with 0. Number system 1 (“UPC-E1”) is an older variant that many scanners can’t read; consider UPC-A instead.',
      ),
    );
  }
  if (fromA) notes.push(info('Shortened from UPC-A ' + fromA + '.'));
  else {
    if (check === undefined) notes.push(info('Check digit ' + want + ' added.'));
    notes.push(info('Stands for UPC-A ' + a11 + want + '.'));
  }
  const parity = UPCE_PARITY[want] ?? '';
  let bits = '101';
  for (let i = 0; i < 6; i++) {
    const even = (parity[i] === 'E') !== (ns === '1');
    bits += digitBits(even ? 'G' : 'L', at(six, i));
  }
  bits += '010101';
  const tall: boolean[] = [];
  for (let m = 0; m < bits.length; m++) tall.push(m < 3 || m >= 45);
  return { bits, tall, value: full, upca: a11 + want, notes, text: { kind: 'upce', s: full } };
}
