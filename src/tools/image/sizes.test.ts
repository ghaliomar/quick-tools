import { describe, expect, it } from 'vitest';
import { formatBytes, formatChange, formatSize } from './sizes';

describe('sizes', () => {
  it('formats bytes', () => {
    expect(formatBytes(850)).toBe('850 B');
    expect(formatBytes(1234)).toBe('1.2 KB');
    expect(formatBytes(812_400)).toBe('812 KB');
    expect(formatBytes(2_412_000)).toBe('2.41 MB');
    expect(formatBytes(24_100_000)).toBe('24.1 MB');
  });

  it('formats the change in percent with a minus sign', () => {
    expect(formatChange(2_400_000, 812_000)).toBe('\u221266%');
    expect(formatChange(100, 112)).toBe('+12%');
    expect(formatChange(100, 100)).toBe('0%');
    expect(formatChange(0, 10)).toBe('');
  });

  it('formats dimensions', () => {
    expect(formatSize(4032, 3024)).toBe('4032 × 3024');
  });
});
