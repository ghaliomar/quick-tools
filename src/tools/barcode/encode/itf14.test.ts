import { describe, expect, it } from 'vitest';
import { isRejected, type Encoded } from '../types.ts';
import { I25, itf14 } from './itf14.ts';

describe('ITF-14', () => {
  it('encodes 14 digits as interleaved pairs between start and stop patterns', () => {
    const enc = itf14('1540014128876') as Encoded;
    expect(enc.value).toBe('15400141288763');
    // Start 4 modules, 7 pairs of 2 × (2 wide × 3 + 3 narrow) = 18 modules, stop 5 modules.
    expect(enc.bits).toHaveLength(4 + 7 * 18 + 5);
    expect(enc.bits.slice(0, 4)).toBe('1010');
    expect(enc.bits.slice(-5)).toBe('11101');
    // First pair 1 and 5: bars 10001 (3 1 1 1 3), spaces 10100 (3 1 3 1 1), interleaved.
    expect(I25[1]).toBe('10001');
    expect(I25[5]).toBe('10100');
    expect(enc.bits.slice(4, 22)).toBe(
      '111' + '000' + '1' + '0' + '1' + '000' + '1' + '0' + '111' + '0',
    );
    expect(enc.text.s).toBe('1 54 00141 28876 3');
  });

  it('asks for bearer bars, which the layout draws when they are on', () => {
    expect((itf14('15400141288763') as Encoded).bearer).toBe(true);
  });

  it('rejects a wrong check digit with the fix', () => {
    const r = itf14('15400141288760');
    expect(isRejected(r) && r.fix).toBe('15400141288763');
  });
});
