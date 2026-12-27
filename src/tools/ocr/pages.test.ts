import { describe, expect, it } from 'vitest';
import { fitScale, MAX_AREA, MAX_PAGES, pickPages, PDF_DPI } from './pages';

describe('pickPages', () => {
  it('picks every page when the field is empty', () => {
    expect(pickPages('', 3)).toEqual({ pages: [0, 1, 2] });
    expect(pickPages('  ', 1)).toEqual({ pages: [0] });
  });

  it('reads ranges, in order and each page once', () => {
    expect(pickPages('1-3, 5', 6)).toEqual({ pages: [0, 1, 2, 4] });
    expect(pickPages('5, 2-3, 3', 6)).toEqual({ pages: [1, 2, 4] });
    expect(pickPages('4-', 6)).toEqual({ pages: [3, 4, 5] });
  });

  it('explains ranges it cannot use', () => {
    expect(pickPages('7', 6).error).toBe('There are only 6 pages, so “7” does not fit.');
    expect(pickPages('a', 6).error).toMatch(/is not a page or a range/);
  });

  it('takes at most MAX_PAGES pages in one run', () => {
    expect(pickPages('', MAX_PAGES).pages).toHaveLength(MAX_PAGES);
    expect(pickPages('', MAX_PAGES + 1).error).toBe(
      'That is 501 pages, and one run takes up to 500. Pick fewer with a page range such as 1-500.',
    );
    expect(pickPages('1-500', 900).pages).toHaveLength(500);
  });
});

describe('fitScale', () => {
  it('keeps images that fit', () => {
    expect(fitScale(2000, 1000)).toEqual({ scale: 1, width: 2000, height: 1000 });
  });

  it('draws a Letter page at 300 dpi', () => {
    expect(fitScale(612, 792, PDF_DPI / 72)).toEqual({
      scale: PDF_DPI / 72,
      width: 2550,
      height: 3300,
    });
  });

  it('scales down long and large images', () => {
    const long = fitScale(20_000, 500);
    expect(long.width).toBe(10_000);
    expect(long.height).toBe(250);
    const large = fitScale(8000, 8000);
    expect(large.width * large.height).toBeLessThanOrEqual(MAX_AREA);
    expect(large.width).toBe(4096);
  });
});
