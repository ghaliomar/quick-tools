import { describe, expect, it } from 'vitest';
import { crc32 } from './crc32.ts';

const ascii = (s: string) => new TextEncoder().encode(s);

describe('crc32', () => {
  it('matches known check values', () => {
    expect(crc32(new Uint8Array())).toBe(0);
    expect(crc32(ascii('123456789'))).toBe(0xcbf43926);
    expect(crc32(ascii('The quick brown fox jumps over the lazy dog'))).toBe(0x414fa339);
    expect(crc32(ascii('IEND'))).toBe(0xae426082);
  });

  it('covers every byte value', () => {
    expect(crc32(Uint8Array.from({ length: 256 }, (_, i) => i))).toBe(0x29058c73);
  });

  it('returns an unsigned 32-bit integer', () => {
    const value = crc32(ascii('IEND'));
    expect(value).toBeGreaterThan(0x7fffffff);
    expect(Number.isInteger(value)).toBe(true);
  });

  it('handles large inputs', () => {
    expect(crc32(new Uint8Array(1 << 20))).toBe(0xa738ea1c);
    expect(crc32(Uint8Array.from({ length: 3_000_000 }, (_, i) => (i * 7) & 255))).toBe(0xb6552d83);
  });

  it('reads only the view it is given', () => {
    const buffer = ascii('xx123456789yy');
    expect(crc32(buffer.subarray(2, 11))).toBe(0xcbf43926);
  });
});
