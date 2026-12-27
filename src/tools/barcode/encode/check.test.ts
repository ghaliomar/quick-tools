import { describe, expect, it } from 'vitest';
import { digitsOnly, gs1Check, widthsToBits, withCheck } from './check.ts';

describe('gs1Check', () => {
  it('computes GS1 check digits for standard test values', () => {
    expect(gs1Check('400638133393')).toBe(1); // EAN-13 4006381333931
    expect(gs1Check('590123412345')).toBe(7); // EAN-13 5901234123457
    expect(gs1Check('03600029145')).toBe(2); // UPC-A 036000291452
    expect(gs1Check('9638507')).toBe(4); // EAN-8 96385074
    expect(gs1Check('1540014128876')).toBe(3); // ITF-14 15400141288763
    expect(gs1Check('10614141123456789')).toBe(7); // SSCC 106141411234567897
    expect(gs1Check('978030640615')).toBe(7); // ISBN-13 9780306406157
  });
});

describe('withCheck', () => {
  it('adds a missing check digit', () => {
    expect(withCheck('590123412345', 12, 'EAN-13')).toEqual({ full: '5901234123457', added: true });
  });

  it('accepts a correct one', () => {
    expect(withCheck('5901234123457', 12, 'EAN-13')).toEqual({
      full: '5901234123457',
      added: false,
    });
  });

  it('rejects a wrong one and offers the corrected value', () => {
    expect(withCheck('5901234123450', 12, 'EAN-13')).toEqual({
      error: 'The check digit (the last one) should be 7, not 0. A scanner would reject this code.',
      fix: '5901234123457',
    });
  });

  it('rejects other lengths', () => {
    expect(withCheck('123', 12, 'EAN-13')).toEqual({
      error: 'EAN-13 needs 12 digits, or 13 with the check digit. This value has 3.',
    });
  });
});

describe('digitsOnly', () => {
  it('drops spaces and hyphens', () => {
    expect(digitsOnly(' 400-6381 33393 ', 'EAN-13')).toEqual({ s: '400638133393' });
  });

  it('rejects letters and empty input', () => {
    expect(digitsOnly('12a', 'EAN-8')).toEqual({ error: 'EAN-8 holds digits only.' });
    expect(digitsOnly(' - ', 'EAN-8')).toEqual({ error: 'Type the digits to encode.' });
  });
});

describe('widthsToBits', () => {
  it('alternates bars and spaces', () => {
    expect(widthsToBits([2, 1, 1, 3])).toBe('1101000');
  });
});
