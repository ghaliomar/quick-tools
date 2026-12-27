import { describe, expect, it } from 'vitest';
import { isRejected, type Encoded, type Encoding } from '../types.ts';
import { EAN_G, EAN_L, EAN_R, eanTall } from './ean-common.ts';
import { ean13, EAN13_PARITY } from './ean13.ts';
import { ean8 } from './ean8.ts';
import { upca } from './upca.ts';

function ok(enc: Encoding): Encoded {
  if (isRejected(enc)) throw new Error(enc.error);
  return enc;
}

/** Splits EAN-13 modules into guards and digit patterns. */
function ean13Parts(bits: string) {
  const left = Array.from({ length: 6 }, (_, i) => bits.slice(3 + 7 * i, 10 + 7 * i));
  const right = Array.from({ length: 6 }, (_, i) => bits.slice(50 + 7 * i, 57 + 7 * i));
  return { start: bits.slice(0, 3), centre: bits.slice(45, 50), end: bits.slice(92), left, right };
}

/** The parity (L or G) of each left-hand pattern. */
const parityOf = (patterns: string[]) =>
  patterns.map((p) => (EAN_L.includes(p as never) ? 'L' : EAN_G.includes(p) ? 'G' : '?')).join('');

describe('digit patterns', () => {
  it('have seven modules, R is L inverted and G is R reversed', () => {
    expect(EAN_L[0]).toBe('0001101');
    expect(EAN_R[0]).toBe('1110010');
    expect(EAN_G[0]).toBe('0100111');
    for (const p of [...EAN_L, ...EAN_R, ...EAN_G]) expect(p).toHaveLength(7);
  });
});

describe('EAN-13', () => {
  it('encodes 4006381333931 with guards, parity from the first digit and R on the right', () => {
    const enc = ok(ean13('4006381333931'));
    expect(enc.value).toBe('4006381333931');
    expect(enc.bits).toHaveLength(95);
    const parts = ean13Parts(enc.bits);
    expect([parts.start, parts.centre, parts.end]).toEqual(['101', '01010', '101']);
    expect(parityOf(parts.left)).toBe(EAN13_PARITY[4]);
    expect(parityOf(parts.left)).toBe('LGLLGG');
    expect(parts.right).toEqual(Array.from('333931', (d) => EAN_R[Number(d)]));
    expect(enc.notes).toEqual([]);
  });

  it('uses the parity pattern for codes starting with 6', () => {
    const enc = ok(ean13('6291041500213'));
    expect(parityOf(ean13Parts(enc.bits).left)).toBe('LGGGLL');
    const added = ok(ean13('693123456789'));
    expect(added.value).toBe('6931234567899');
    expect(parityOf(ean13Parts(added.bits).left)).toBe('LGGGLL');
  });

  it('uses all-L parity for codes starting with 0 (UPC-A)', () => {
    expect(parityOf(ean13Parts(ok(ean13('0036000291452')).bits).left)).toBe('LLLLLL');
  });

  it('adds the check digit and says so', () => {
    const enc = ok(ean13('590123412345'));
    expect(enc.value).toBe('5901234123457');
    expect(enc.notes[0]).toEqual({ kind: 'info', text: 'Check digit 7 added.' });
  });

  it('rejects a wrong check digit with the fix', () => {
    expect(ean13('5901234123450')).toMatchObject({ fix: '5901234123457' });
  });

  it('converts an ISBN-10, X included, to its 978 form', () => {
    expect(ok(ean13('0-306-40615-2')).value).toBe('9780306406157');
    const x = ok(ean13('080442957X'));
    expect(x.value).toBe('9780804429573');
    expect(x.notes[0]?.text).toContain('ISBN-10 080442957X converted');
    expect(ok(ean13('0306406153')).notes[0]?.text).toContain('Its own check digit looks wrong');
  });

  it('hints at the EAN-13 form of a 12-digit UPC-A', () => {
    const enc = ok(ean13('036000291452'));
    expect(enc.notes[1]).toMatchObject({ kind: 'info', fix: '0036000291452' });
    // Not for ISBN prefixes.
    expect(ok(ean13('978030640615')).notes.some((n) => n.fix)).toBe(false);
  });

  it('marks guard bars as tall', () => {
    const tall = ok(ean13('5901234123457')).tall ?? [];
    expect(tall.map((t) => (t ? 1 : 0)).join('')).toBe(
      eanTall(95, 6)
        .map((t) => (t ? 1 : 0))
        .join(''),
    );
    expect(tall.filter(Boolean)).toHaveLength(11);
  });
});

describe('EAN-8', () => {
  it('encodes 96385074 with four L digits and four R digits', () => {
    const enc = ok(ean8('9638507'));
    expect(enc.value).toBe('96385074');
    expect(enc.bits).toHaveLength(67);
    expect(enc.bits.slice(3, 10)).toBe(EAN_L[9]);
    expect(enc.bits.slice(36, 43)).toBe(EAN_R[5]);
    expect(enc.bits.slice(31, 36)).toBe('01010');
  });

  it('rejects a wrong check digit', () => {
    expect(ean8('96385070')).toMatchObject({ fix: '96385074' });
  });
});

describe('UPC-A', () => {
  it('encodes like an EAN-13 with a leading 0, with the outer digits tall', () => {
    const enc = ok(upca('03600029145'));
    expect(enc.value).toBe('036000291452');
    expect(enc.bits).toBe(ok(ean13('0036000291452')).bits);
    const tall = enc.tall ?? [];
    expect(tall.slice(0, 10).every(Boolean)).toBe(true);
    expect(tall.slice(85).every(Boolean)).toBe(true);
    expect(tall[10]).toBe(false);
  });

  it('rejects a wrong check digit', () => {
    expect(upca('036000291453')).toMatchObject({ fix: '036000291452' });
  });
});
