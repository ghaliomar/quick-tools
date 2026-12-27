import { describe, expect, it } from 'vitest';
import { isRejected, type Encoded, type Encoding } from '../types.ts';
import { EAN_G, EAN_L } from './ean-common.ts';
import { upcaToUpce, upce, upceToUpca } from './upce.ts';

function ok(enc: Encoding): Encoded {
  if (isRejected(enc)) throw new Error(enc.error);
  return enc;
}

describe('UPC-E expansion', () => {
  it('last digit 0 to 2: manufacturer digits, the last digit, four zeros, three item digits', () => {
    expect(upceToUpca('0', '123450')).toBe('01200000345');
    expect(upceToUpca('0', '123451')).toBe('01210000345');
    expect(upceToUpca('0', '123452')).toBe('01220000345');
  });

  it('last digit 3: three manufacturer digits, five zeros, two item digits', () => {
    expect(upceToUpca('0', '123453')).toBe('01230000045');
  });

  it('last digit 4: four manufacturer digits, five zeros, one item digit', () => {
    expect(upceToUpca('0', '123414')).toBe('01234000001');
  });

  it('last digit 5 to 9: five manufacturer digits, four zeros, the last digit', () => {
    expect(upceToUpca('0', '123455')).toBe('01234500005');
    expect(upceToUpca('0', '123457')).toBe('01234500007');
    expect(upceToUpca('1', '123459')).toBe('11234500009');
  });

  it('shortens UPC-A codes back to their standard UPC-E form', () => {
    for (const six of ['123450', '123451', '123452', '123453', '123414', '123455', '425261']) {
      expect(upcaToUpce(upceToUpca('0', six))).toBe(six);
    }
    expect(upcaToUpce('03600029145')).toBeNull();
    expect(upcaToUpce('21234500005')).toBeNull();
  });
});

describe('UPC-E', () => {
  it('encodes 04252614 with parity from the check digit', () => {
    const enc = ok(upce('0425261'));
    expect(enc.value).toBe('04252614');
    expect(enc.upca).toBe('042100005264');
    expect(enc.bits).toHaveLength(51);
    expect(enc.bits.slice(0, 3)).toBe('101');
    expect(enc.bits.slice(45)).toBe('010101');
    // Check digit 4: EOEEOO for number system 0 (E = G, O = L).
    const patterns = Array.from({ length: 6 }, (_, i) => enc.bits.slice(3 + 7 * i, 10 + 7 * i));
    const parity = patterns.map((p) =>
      EAN_G.includes(p) ? 'E' : EAN_L.includes(p as never) ? 'O' : '?',
    );
    expect(parity.join('')).toBe('EOEEOO');
  });

  it('uses the opposite parities for number system 1 and warns about it', () => {
    const ns0 = ok(upce('0425261'));
    const ns1 = ok(upce('1425261'));
    const parity = (bits: string) =>
      Array.from({ length: 6 }, (_, i) =>
        EAN_G.includes(bits.slice(3 + 7 * i, 10 + 7 * i)) ? 'E' : 'O',
      ).join('');
    const check0 = Number(ns0.value[7]);
    const check1 = Number(ns1.value[7]);
    expect(ns1.notes[0]?.kind).toBe('warning');
    // Same check digit table, inverted.
    if (check0 === check1)
      expect(parity(ns1.bits)).toBe(
        parity(ns0.bits).replace(/[EO]/g, (c) => (c === 'E' ? 'O' : 'E')),
      );
  });

  it('takes 6, 7 or 8 digits, or a 12-digit UPC-A', () => {
    expect(ok(upce('425261')).value).toBe('04252614');
    expect(ok(upce('04252614')).value).toBe('04252614');
    const fromA = ok(upce('0 12345 00006 5'));
    expect(fromA.value).toBe('01234565');
    expect(fromA.notes).toContainEqual({
      kind: 'info',
      text: 'Shortened from UPC-A 012345000065.',
    });
  });

  it('refuses forms other than the standard one, with the fix', () => {
    expect(upce('0120003')).toMatchObject({ fix: '01200003' });
  });

  it('refuses a wrong check digit, with the fix', () => {
    expect(upce('04252610')).toMatchObject({ fix: '04252614' });
  });

  it('refuses UPC-A codes that cannot be shortened and other number systems', () => {
    expect(upce('036000291452')).toMatchObject({
      error: expect.stringContaining('can’t be shortened'),
    });
    expect(upce('2425261')).toMatchObject({ error: expect.stringContaining('starts with 2') });
    expect(upce('12345')).toMatchObject({ error: expect.stringContaining('This value has 5') });
  });
});
