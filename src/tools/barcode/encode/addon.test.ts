import { describe, expect, it } from 'vitest';
import { isRejected, type Encoded } from '../types.ts';
import { addonBits, ean5Checksum, withAddon } from './addon.ts';
import { EAN_G, EAN_L } from './ean-common.ts';
import { ean13 } from './ean13.ts';

/** The parity (L or G) of each digit of an add-on. */
function parity(bits: string): string {
  let out = '';
  for (let at = 4; at < bits.length; at += 9) {
    const p = bits.slice(at, at + 7);
    out += EAN_L.includes(p as never) ? 'L' : EAN_G.includes(p) ? 'G' : '?';
  }
  return out;
}

const EAN5_EXPECTED = [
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
];

describe('EAN-5 parity for every checksum', () => {
  for (const [checksum, expected] of EAN5_EXPECTED.entries()) {
    it(`checksum ${checksum}: ${expected}`, () => {
      let value = '';
      for (let n = 0; n < 100000 && !value; n++) {
        const s = String(n).padStart(5, '0');
        if (ean5Checksum(s) === checksum) value = s;
      }
      expect(parity(addonBits(value))).toBe(expected);
    });
  }
});

describe('add-ons', () => {
  it('EAN-2 parity follows the value mod 4', () => {
    expect(parity(addonBits('12'))).toBe('LL'); // 12 mod 4 = 0
    expect(parity(addonBits('05'))).toBe('LG'); // 1
    expect(parity(addonBits('34'))).toBe('GL'); // 2
    expect(parity(addonBits('99'))).toBe('GG'); // 3
    expect(addonBits('12')).toHaveLength(20);
    expect(addonBits('12').slice(0, 4)).toBe('1011');
    expect(addonBits('12').slice(11, 13)).toBe('01');
  });

  it('EAN-5 parity follows its checksum', () => {
    // 52495: 3 × (5 + 4 + 5) + 9 × (2 + 9) = 141, checksum 1.
    expect(ean5Checksum('52495')).toBe(1);
    expect(parity(addonBits('52495'))).toBe('GLGLL');
    // 51995: 3 × (5 + 9 + 5) + 9 × (1 + 9) = 147, checksum 7.
    expect(ean5Checksum('51995')).toBe(7);
    expect(parity(addonBits('51995'))).toBe('LGLGL');
    expect(addonBits('51995')).toHaveLength(47);
  });

  it('spells out a US book price and "no suggested price"', () => {
    const book = ean13('9780306406157') as Encoded;
    const price = withAddon(book, '51995') as Encoded;
    expect(price.addon).toEqual({ s: '51995', bits: addonBits('51995') });
    expect(price.notes.at(-1)?.text).toBe('Add-on 51995: US price $19.95.');
    const none = withAddon(book, '90000') as Encoded;
    expect(none.notes.at(-1)?.text).toBe('Add-on 90000: no suggested price.');
  });

  it('rejects other lengths and marks the add-on field', () => {
    const r = withAddon(ean13('5901234123457'), '123');
    expect(isRejected(r) && r.field).toBe('addon');
  });

  it('leaves the encoding alone without an add-on', () => {
    const enc = ean13('5901234123457');
    expect(withAddon(enc, '')).toBe(enc);
  });
});
