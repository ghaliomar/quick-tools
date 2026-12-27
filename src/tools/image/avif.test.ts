import { describe, expect, it } from 'vitest';
import { fixture } from '../../../tests/fixtures/image/files.ts';
import { tagAvifSrgb } from './avif';
import { inspect } from './containers';

describe('tagAvifSrgb', () => {
  it('sets the nclx box to sRGB primaries and transfer, keeping the matrix and range', () => {
    const avif = fixture('orient-2.avif');
    const before = inspect(avif).cicp;
    expect(before).not.toBeNull();
    const out = tagAvifSrgb(avif.slice());
    expect(inspect(out).cicp).toEqual({ ...before, primaries: 1, transfer: 13 });
    expect(out.length).toBe(avif.length);
  });

  it('leaves files without an nclx box alone', () => {
    const avif = fixture('p3.avif');
    expect(tagAvifSrgb(avif.slice())).toEqual(avif);
  });
});
