import { describe, expect, it } from 'vitest';
import { dropBeforeId, moveIdsBefore, movedMessage, shiftSelection } from './reorder';

describe('shiftSelection', () => {
  it('moves each run past its neighbour, keeping order', () => {
    expect(shiftSelection(5, [1, 3], -1)).toEqual([1, 0, 3, 2, 4]);
    expect(shiftSelection(5, [1, 2], 1)).toEqual([0, 3, 1, 2, 4]);
    expect(shiftSelection(5, [4], 1, 3)).toBeNull();
    expect(shiftSelection(5, [0, 3], -1)).toEqual([0, 1, 3, 2, 4]);
    expect(shiftSelection(6, [0], 1, 3)).toEqual([1, 2, 3, 0, 4, 5]);
  });
});

describe('drops', () => {
  const ids = [1, 2, 3, 4, 5];
  it('finds where dropped pages go', () => {
    expect(dropBeforeId(ids, [2], 4, true)).toBe(4);
    expect(dropBeforeId(ids, [4], 3, false)).toBe(5);
    expect(dropBeforeId(ids, [5], 4, false)).toBeNull();
    expect(dropBeforeId(ids, [1], 9, false)).toBeNull();
  });
  it('moves ids before another, or returns null for no change', () => {
    expect(moveIdsBefore(ids, [5, 2], 1)).toEqual([2, 5, 1, 3, 4]);
    expect(moveIdsBefore(ids, [1, 3], null)).toEqual([2, 4, 5, 1, 3]);
    expect(moveIdsBefore(ids, [2, 3], 3)).toBeNull();
    expect(moveIdsBefore(ids, [1], 9)).toBeNull();
  });
});

describe('movedMessage', () => {
  it('says where pages went', () => {
    expect(movedMessage([2], 5)).toBe('Moved to position 2 of 5.');
    expect(movedMessage([4, 3], 5)).toBe('2 pages moved, now at positions 3 to 4 of 5.');
    expect(movedMessage([1, 3], 5)).toBe('2 pages moved, now at positions 1, 3 of 5.');
    expect(movedMessage([1, 3, 5, 7, 9, 11], 12)).toBe(
      '6 pages moved, the first now at position 1 of 12.',
    );
    expect(movedMessage([], 3)).toBe('');
  });
});
