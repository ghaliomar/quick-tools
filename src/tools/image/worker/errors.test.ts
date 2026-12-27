import { describe, expect, it } from 'vitest';
import { PlainError, plainMessage } from './errors';

describe('plainMessage', () => {
  it('passes plain messages and failed loads through', () => {
    expect(
      plainMessage(new PlainError('CMYK JPEG files are not supported.'), 'decode', 'jpeg', null),
    ).toBe('CMYK JPEG files are not supported.');
    const load = 'Failed to fetch dynamically imported module: x.js';
    expect(plainMessage(new TypeError(load), 'decode', 'png', null)).toBe(load);
  });

  it('maps library errors to one sentence per stage and format', () => {
    const raw = new Error('RuntimeError: memory access out of bounds');
    expect(plainMessage(raw, 'decode', 'webp', null)).toBe(
      'The WebP data could not be decoded; the file may be damaged.',
    );
    expect(plainMessage(new Error('Encoding error.'), 'encode', 'png', 'avif')).toBe(
      'AVIF encoding failed.',
    );
    expect(plainMessage(new Error('Damaged PNG file.'), 'read', null, null)).toBe(
      'Damaged PNG file.',
    );
    expect(plainMessage(new Error('offset is out of bounds'), 'read', null, null)).toBe(
      'The file could not be read; it may be damaged.',
    );
  });

  it('names running out of memory', () => {
    expect(plainMessage(new Error('Aborted(OOM)'), 'decode', 'jpeg', null)).toBe(
      'The browser ran out of memory while processing this image.',
    );
    expect(
      plainMessage(new RangeError('Array buffer allocation failed'), 'process', 'jpeg', null),
    ).toMatch(/out of memory/);
  });
});
