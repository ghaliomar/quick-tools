import { describe, expect, it } from 'vitest';
import { formatHash } from '../../shared/hash.ts';
import {
  DEFAULT_STATE,
  HASH_OPTIONS,
  initialState,
  mathInput,
  parseSaved,
  shareLink,
  SIZES,
  sizeScale,
  texFromHash,
} from './state.ts';

const loc = { origin: 'https://ghaliomar.com', pathname: '/quick-tools/latex.html' };

describe('parseSaved', () => {
  it('reads the shape the page saved before the port', () => {
    expect(parseSaved({ tex: 'e^{i\\pi}+1=0', size: '\\huge', inline: true })).toEqual({
      tex: 'e^{i\\pi}+1=0',
      size: '\\huge',
      inline: true,
    });
    expect(parseSaved({ tex: 'x', size: '', inline: false })).toEqual({
      tex: 'x',
      size: '',
      inline: false,
    });
  });

  it('fills in missing or unknown values', () => {
    expect(parseSaved({})).toEqual(DEFAULT_STATE);
    expect(parseSaved({ tex: 3, size: '\\tiny', inline: 1 })).toEqual({
      tex: '',
      size: '\\Large',
      inline: true,
    });
    expect(parseSaved({ tex: 'x', size: null })).toEqual({ ...DEFAULT_STATE, tex: 'x' });
  });

  it('rejects values that are not objects', () => {
    expect(parseSaved('x')).toBeUndefined();
    expect(parseSaved(null)).toBeUndefined();
    expect(parseSaved(['x'])).toBeUndefined();
  });

  it('accepts every size in the menu', () => {
    for (const { value } of SIZES) expect(parseSaved({ size: value })?.size).toBe(value);
  });
});

describe('share links', () => {
  it('reads the equation after #tex=, raw & included', () => {
    expect(texFromHash('#tex=\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}')).toBe(
      '\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}',
    );
    expect(texFromHash('#tex=x%5E2%20%2B%201')).toBe('x^2 + 1');
    expect(texFromHash('#tex=100%')).toBe('100%');
    expect(texFromHash('')).toBeUndefined();
    expect(texFromHash('#other=1')).toBeUndefined();
    expect(texFromHash('#tex')).toBeUndefined();
    expect(texFromHash('#textual=1')).toBeUndefined();
    expect(texFromHash('#tex=')).toBe('');
    expect(texFromHash('#a=1&tex=x&y')).toBe('x&y');
  });

  it('writes links that read back to the same text', () => {
    const tex = '\\begin{bmatrix} 1 & 2 \\\\ 3 & 4 \\end{bmatrix}\n% a = b';
    const link = shareLink(tex, loc);
    expect(link).toBe(`${loc.origin}${loc.pathname}#tex=${encodeURIComponent(tex)}`);
    expect(texFromHash(new URL(link).hash)).toBe(tex);
    expect(formatHash({ tex }, HASH_OPTIONS)).toBe(`#tex=${encodeURIComponent(tex)}`);
  });

  it('lets a link override the saved equation but not the options', () => {
    const saved = { tex: 'saved', size: '\\huge', inline: true } as const;
    expect(initialState(saved, '#tex=a%26b')).toEqual({ ...saved, tex: 'a&b' });
    expect(initialState(saved, '')).toBe(saved);
  });
});

describe('mathInput', () => {
  it('leaves the size out of the TeX and maps inline to text style', () => {
    expect(mathInput({ tex: ' x^2 \n', size: '\\Large', inline: false })).toEqual({
      tex: 'x^2',
      display: true,
    });
    expect(mathInput({ tex: 'x^2', size: '', inline: true })).toEqual({
      tex: 'x^2',
      display: false,
    });
  });

  it('is null for a blank equation', () => {
    expect(mathInput({ tex: ' \n\t', size: '\\Large', inline: false })).toBeNull();
  });
});

describe('sizeScale', () => {
  it('uses the LaTeX factors', () => {
    expect(SIZES.map(({ value }) => sizeScale(value))).toEqual([1, 1.2, 1.44, 1.728, 2.074, 2.488]);
  });
});
