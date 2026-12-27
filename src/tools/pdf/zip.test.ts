import { describe, expect, it } from 'vitest';
import { readZip } from '../../../tests/golden/pdf.ts';
import { zip } from './zip';

describe('zip', () => {
  it('stores entries with UTF-8 names that read back', () => {
    const files = [
      { name: 'a.pdf', bytes: new Uint8Array([1, 2, 3]) },
      { name: 'résumé (2).pdf', bytes: new Uint8Array(1000).fill(7) },
    ];
    const out = zip(files, new Date(2024, 4, 6, 12, 30, 10));
    expect(readZip(out)).toEqual(files);
    const view = new DataView(out.buffer);
    expect(view.getUint16(6, true)).toBe(0x0800);
    expect(view.getUint16(12, true)).toBe(((2024 - 1980) << 9) | (5 << 5) | 6);
  });
});
