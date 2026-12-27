import { describe, expect, it } from 'vitest';
import {
  fromBase64Url,
  isShareHash,
  packSource,
  readShareHash,
  shareHash,
  toBase64Url,
  unpackSource,
} from './share.ts';

const LIMIT = 200 * 1024;

describe('base64url', () => {
  it('round-trips bytes without padding or + and /', () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, index) => index);
    const text = toBase64Url(bytes);
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(fromBase64Url(text)).toEqual(bytes);
    expect(fromBase64Url(`${toBase64Url(new Uint8Array([1]))}==`)).toEqual(new Uint8Array([1]));
  });

  it('refuses other characters', () => {
    expect(() => fromBase64Url('ab+c')).toThrow();
    expect(() => fromBase64Url('ab c')).toThrow();
  });
});

describe('packSource and unpackSource', () => {
  it('round-trips Unicode', async () => {
    const source = 'graph { "Straße" -- "東京" -- "🙂" -- "a&b=c#d" }\n\ttab';
    expect(await unpackSource(await packSource(source), LIMIT)).toBe(source);
  });

  it('round-trips a 100 KB source into a shorter link', async () => {
    const lines = Array.from({ length: 6000 }, (_, index) => `  n${index} -> n${index + 1};`);
    const source = `digraph {\n${lines.join('\n')}\n}\n`.slice(0, 100 * 1024);
    expect(source.length).toBe(100 * 1024);
    const packed = await packSource(source);
    expect(packed.length).toBeLessThan(source.length / 2);
    expect(await unpackSource(packed, LIMIT)).toBe(source);
  });

  it('stops at the size limit', async () => {
    const packed = await packSource('x'.repeat(LIMIT + 1));
    await expect(unpackSource(packed, LIMIT)).rejects.toThrow(/too large/);
    await expect(unpackSource(await packSource('x'.repeat(LIMIT)), LIMIT)).resolves.toHaveLength(
      LIMIT,
    );
  });

  it('refuses data that is not deflate-raw UTF-8', async () => {
    await expect(unpackSource('AAAA', LIMIT)).rejects.toThrow();
  });
});

describe('share hashes', () => {
  it('writes and reads #lang=…&z=…', async () => {
    const hash = await shareHash('dot', 'digraph { a -> b }');
    expect(hash).toMatch(/^#lang=dot&z=[A-Za-z0-9_-]+$/);
    expect(isShareHash(hash)).toBe(true);
    expect(await readShareHash(hash, LIMIT)).toEqual({
      language: 'dot',
      source: 'digraph { a -> b }',
    });
  });

  it('ignores other hashes', async () => {
    expect(isShareHash('#lang=dot')).toBe(false);
    expect(isShareHash('')).toBe(false);
    expect(await readShareHash('#z=abc', LIMIT)).toBeNull();
  });

  it('reports unknown languages and damaged links', async () => {
    await expect(readShareHash('#lang=plantuml&z=AAAA', LIMIT)).rejects.toThrow(/Unknown/);
    await expect(readShareHash('#lang=dot&z=@@@', LIMIT)).rejects.toThrow(/damaged/);
  });
});
