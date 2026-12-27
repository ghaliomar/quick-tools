import { describe, expect, it } from 'vitest';
import { defaultOptions, parseSaved, toSaved } from './settings';

describe('saved options', () => {
  const fallback = defaultOptions('en-US');
  it('defaults', () => {
    expect(fallback).toEqual({
      splitMode: 'each',
      everyN: 2,
      ranges: '',
      imgSize: 'letter',
      imgMargin: true,
    });
  });
  it('reads what the legacy page saved', () => {
    expect(
      parseSaved(
        { splitMode: 'every', everyN: '5', ranges: '1-2', imgSize: 'a4', imgMargin: false },
        fallback,
      ),
    ).toEqual({ splitMode: 'every', everyN: 5, ranges: '1-2', imgSize: 'a4', imgMargin: false });
  });
  it('keeps defaults for what it cannot read', () => {
    expect(parseSaved({ splitMode: 'x', everyN: 'zero', imgSize: 3 }, fallback)).toEqual(fallback);
    expect(parseSaved('text', fallback)).toBeUndefined();
  });
  it('writes the legacy shape', () => {
    expect(toSaved({ ...fallback, everyN: null })).toEqual({
      splitMode: 'each',
      everyN: '',
      ranges: '',
      imgSize: 'letter',
      imgMargin: true,
    });
  });
});
