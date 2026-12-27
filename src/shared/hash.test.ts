// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { clearHash, formatHash, parseHash, readHash, shareUrl, writeHash } from './hash.ts';

describe('parseHash', () => {
  it('reads key-value pairs, with or without the #', () => {
    expect(parseHash('#a=1&b=two')).toEqual({ a: '1', b: 'two' });
    expect(parseHash('a=1&b=two')).toEqual({ a: '1', b: 'two' });
  });

  it('reads links made by the older pages', () => {
    const text = 'https://example.com/?q=a&b#frag ünïcode';
    expect(parseHash('#text=' + encodeURIComponent(text))).toEqual({ text });
    expect(parseHash('#tex=' + encodeURIComponent('\\frac{a}{b} + c'))).toEqual({
      tex: '\\frac{a}{b} + c',
    });
  });

  it('reads a key without = as an empty value', () => {
    expect(parseHash('#sign')).toEqual({ sign: '' });
    expect(parseHash('#a=&b')).toEqual({ a: '', b: '' });
  });

  it('keeps a + as a plus sign', () => {
    expect(parseHash('#text=a+b')).toEqual({ text: 'a+b' });
  });

  it('keeps = signs after the first in the value', () => {
    expect(parseHash('#q=a=b')).toEqual({ q: 'a=b' });
  });

  it('returns nothing for an empty hash', () => {
    expect(parseHash('')).toEqual({});
    expect(parseHash('#')).toEqual({});
  });

  it('skips malformed percent-encoding and empty keys', () => {
    expect(parseHash('#a=%E0%A4%A&b=ok&%zz=1&=x&&c=%')).toEqual({ b: 'ok' });
  });

  it('keeps the first value of a repeated key', () => {
    expect(parseHash('#a=1&a=2')).toEqual({ a: '1' });
  });

  it('does not treat keys as object properties', () => {
    const state = parseHash('#__proto__=x&constructor=y&toString=z');
    expect(state.__proto__).toBe('x');
    expect(state.constructor).toBe('y');
    expect(Object.keys(state)).toEqual(['__proto__', 'constructor', 'toString']);
  });

  it('reads long values', () => {
    const long = 'x'.repeat(100_000) + ' & = #';
    expect(parseHash(formatHash({ text: long }))).toEqual({ text: long });
  });
});

describe('formatHash', () => {
  it('writes pairs in order with percent-encoding', () => {
    expect(formatHash({ text: 'a b&c=d', n: '1' })).toBe('#text=a%20b%26c%3Dd&n=1');
  });

  it('matches the older pages for a single value', () => {
    const t = 'Hello, wörld #1 + 2';
    expect(formatHash({ text: t })).toBe('#text=' + encodeURIComponent(t));
  });

  it('writes an empty value as the bare key', () => {
    expect(formatHash({ sign: '' })).toBe('#sign');
  });

  it('leaves out undefined and null, and returns "" for nothing', () => {
    expect(formatHash({ a: undefined, b: null, c: 'x' })).toBe('#c=x');
    expect(formatHash({})).toBe('');
  });

  it('round-trips through parseHash', () => {
    const state = { 'key with space': 'välue/with?chars#', other: '+%' };
    expect(parseHash(formatHash(state))).toEqual(state);
  });
});

describe('readHash, writeHash and clearHash', () => {
  beforeEach(() => {
    history.replaceState(null, '', '/quick-tools/qr/?x=1');
  });

  it('read the current hash', () => {
    history.replaceState(null, '', '/quick-tools/qr/?x=1#text=hi');
    expect(readHash()).toEqual({ text: 'hi' });
    expect(readHash({ hash: '#a=b' })).toEqual({ a: 'b' });
  });

  it('replace the history entry by default', () => {
    const before = history.length;
    expect(writeHash({ text: 'hello world' })).toBe(true);
    expect(location.pathname + location.search + location.hash).toBe(
      '/quick-tools/qr/?x=1#text=hello%20world',
    );
    expect(history.length).toBe(before);
  });

  it('add a history entry when asked', () => {
    const before = history.length;
    writeHash({ a: '1' }, { push: true });
    expect(history.length).toBe(before + 1);
    expect(location.hash).toBe('#a=1');
  });

  it('remove the hash, # included', () => {
    writeHash({ a: '1' });
    expect(clearHash()).toBe(true);
    expect(location.href.endsWith('/quick-tools/qr/?x=1')).toBe(true);
  });

  it('return false when the browser refuses', () => {
    const original = history.replaceState.bind(history);
    history.replaceState = () => {
      throw new DOMException('Too many calls', 'SecurityError');
    };
    try {
      expect(writeHash({ a: '1' })).toBe(false);
    } finally {
      history.replaceState = original;
    }
  });
});

describe('shareUrl', () => {
  it('links to the page without its query string', () => {
    const loc = {
      origin: 'https://ghaliomar.com',
      pathname: '/quick-tools/latex.html',
      search: '?a',
    };
    expect(shareUrl({ tex: 'x^2' }, loc)).toBe(
      'https://ghaliomar.com/quick-tools/latex.html#tex=x%5E2',
    );
  });
});
