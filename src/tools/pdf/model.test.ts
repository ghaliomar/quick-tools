import { describe, expect, it } from 'vitest';
import {
  chipCounts,
  countText,
  movePagesBefore,
  removePages,
  rotatePages,
  selectOnly,
  selectRange,
  setAllSelected,
  shiftPages,
  toggleSelected,
  type PageEntry,
  type Source,
} from './model';

const pages: PageEntry[] = [1, 2, 3, 4].map((id) => ({
  id,
  source: id < 4 ? 10 : 20,
  index: id < 4 ? id - 1 : 0,
  rotation: 0,
  selected: false,
}));
const ids = (list: readonly PageEntry[] | null) => list?.map((p) => p.id);

describe('page list', () => {
  it('rotates, removes and moves without changing the old list', () => {
    const turned = rotatePages(pages, [2], -90);
    expect(turned[1]?.rotation).toBe(270);
    expect(pages[1]?.rotation).toBe(0);
    expect(rotatePages(turned, [2], 450)[1]?.rotation).toBe(0);
    expect(ids(removePages(pages, [1, 3]))).toEqual([2, 4]);
    expect(ids(movePagesBefore(pages, [4], 1))).toEqual([4, 1, 2, 3]);
    expect(movePagesBefore(pages, [4], null)).toBeNull();
    expect(ids(shiftPages(pages, [1], 1, 2))).toEqual([2, 3, 1, 4]);
    expect(shiftPages(pages, [1], -1)).toBeNull();
  });
  it('selects', () => {
    const sel = (list: readonly PageEntry[]) => list.filter((p) => p.selected).map((p) => p.id);
    expect(sel(selectOnly(pages, 2))).toEqual([2]);
    expect(sel(selectOnly(pages, null))).toEqual([]);
    expect(sel(setAllSelected(pages, true))).toEqual([1, 2, 3, 4]);
    expect(sel(toggleSelected(toggleSelected(pages, 3), 3))).toEqual([]);
    expect(sel(selectRange(selectOnly(pages, 1), 4, 2, false))).toEqual([2, 3, 4]);
    expect(sel(selectRange(selectOnly(pages, 1), 3, 4, true))).toEqual([1, 3, 4]);
  });
  it('counts', () => {
    const sources: Source[] = [
      { id: 10, name: 'a.pdf', kind: 'pdf', count: 3, color: '' },
      { id: 20, name: 'i.png', kind: 'image', count: 1, color: '' },
      { id: 30, name: 'gone.pdf', kind: 'pdf', count: 1, color: '' },
    ];
    expect(chipCounts(sources, pages).map((c) => c.text)).toEqual(['3 pages', 'image']);
    expect(chipCounts(sources, pages.slice(1)).map((c) => c.text)).toEqual([
      '2 of 3 pages',
      'image',
    ]);
    expect(countText([])).toEqual({ full: '', short: '' });
    expect(countText(selectOnly(pages, 1))).toEqual({
      full: '4 pages · 1 selected',
      short: '1 of 4',
    });
    expect(countText(pages.slice(0, 1))).toEqual({ full: '1 page', short: '1' });
  });
});
