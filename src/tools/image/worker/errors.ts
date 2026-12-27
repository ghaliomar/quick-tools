// Plain messages for what goes wrong in a worker. Libraries throw messages such as "memory
// access out of bounds" or "Decoding error"; the page shows one sentence per file instead.

import { formatNames, type InputFormat, type OutputFormat } from '../formats';

/** An error whose message is already written for the page. */
export class PlainError extends Error {
  override name = 'PlainError';
}

/** True for the errors browsers give when a codec's code or WASM file fails to load. */
export function loadFailed(message: string): boolean {
  return /dynamically imported module|importing a module script failed|error loading dynamically|HTTP 404|failed to fetch|networkerror/i.test(
    message,
  );
}

export type Stage = 'read' | 'decode' | 'process' | 'encode';

const outputNames: Record<OutputFormat, string> = {
  jpeg: 'JPEG',
  png: 'PNG',
  webp: 'WebP',
  avif: 'AVIF',
};

/**
 * The message for an error thrown at a stage. Messages of `PlainError`s and of failed loads
 * (which the page answers with a reload notice) pass through unchanged.
 */
export function plainMessage(
  error: unknown,
  stage: Stage,
  input: InputFormat | null,
  output: OutputFormat | null,
): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (error instanceof PlainError || loadFailed(raw)) return raw;
  if (
    /out of memory|\bOOM\b|cannot enlarge memory|allocation failed|invalid typed array length|invalid array buffer length/i.test(
      raw,
    )
  ) {
    return 'The browser ran out of memory while processing this image.';
  }
  switch (stage) {
    case 'read':
      return /^(Damaged|Not a)/.test(raw) ? raw : 'The file could not be read; it may be damaged.';
    case 'decode':
      return `The ${input ? formatNames[input] : 'image'} data could not be decoded; the file may be damaged.`;
    case 'encode':
      return `${output ? outputNames[output] : 'The'} encoding failed.`;
    case 'process':
      return 'Processing failed.';
  }
}
