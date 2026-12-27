// Share links: `diagram/#lang=dot&z=<source>`, where `z` is the source as
// UTF-8, compressed with deflate-raw and written in base64url without padding.

import { formatHash, parseHash } from '../../shared/hash';
import { isLanguage, type Language } from './languages';

async function pump(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Bytes as base64url, without `=` padding. */
export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** Bytes from base64url, with or without padding. Throws on other characters. */
export function fromBase64Url(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*={0,2}$/.test(text)) throw new Error('Not base64url');
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/').replace(/=+$/, ''));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** The source compressed for a link. */
export async function packSource(source: string): Promise<string> {
  const bytes = new TextEncoder().encode(source);
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return toBase64Url(await pump(stream));
}

/**
 * The source from a link's `z` value. Stops with an error once the text would
 * pass `limit` bytes, so a small link cannot expand into a huge text.
 */
export async function unpackSource(packed: string, limit: number): Promise<string> {
  const bytes = fromBase64Url(packed);
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      throw new Error('The diagram in the link is too large');
    }
    parts.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(all);
}

export interface SharedDiagram {
  language: Language;
  source: string;
}

/** Whether a hash looks like a share link: it has `lang` and `z`. */
export function isShareHash(hash: string): boolean {
  const state = parseHash(hash);
  return 'lang' in state && 'z' in state;
}

/** The hash of a share link, `#lang=…&z=…`. */
export async function shareHash(language: Language, source: string): Promise<string> {
  return formatHash({ lang: language, z: await packSource(source) });
}

/**
 * The diagram in a share link's hash, null when the hash is not a share link,
 * or an error when it is one but cannot be read.
 */
export async function readShareHash(hash: string, limit: number): Promise<SharedDiagram | null> {
  const state = parseHash(hash);
  const { lang, z } = state;
  if (lang === undefined || z === undefined) return null;
  if (!isLanguage(lang)) throw new Error(`Unknown diagram language "${lang}"`);
  let source: string;
  try {
    source = await unpackSource(z, limit);
  } catch (failure) {
    if (failure instanceof Error && failure.message.includes('too large')) throw failure;
    throw new Error('The link is damaged: its diagram cannot be read', { cause: failure });
  }
  return { language: lang, source };
}
