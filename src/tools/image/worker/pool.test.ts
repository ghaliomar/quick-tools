import { describe, expect, it } from 'vitest';
import { canStart } from './pool';

const MP = 1_000_000;

describe('canStart', () => {
  it('runs up to two images at a time', () => {
    expect(canStart(12 * MP, [])).toBe(true);
    expect(canStart(12 * MP, [12 * MP])).toBe(true);
    expect(canStart(12 * MP, [12 * MP, 12 * MP])).toBe(false);
  });

  it('runs an image above 40 million pixels alone', () => {
    expect(canStart(48 * MP, [])).toBe(true);
    expect(canStart(48 * MP, [1 * MP])).toBe(false);
    expect(canStart(1 * MP, [48 * MP])).toBe(false);
    expect(canStart(40 * MP, [40 * MP])).toBe(true);
  });
});
