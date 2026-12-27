import type { TextLayer } from './searchable';

// Messages between the page and the searchable PDF worker.

export type SearchableRequest =
  | { id: number; op: 'merge'; pdfs: Uint8Array[] }
  | { id: number; op: 'layers'; original: Uint8Array; layers: TextLayer[] };

export type SearchableReply =
  /** Sent once when the worker has started. */
  | { ready: true }
  | { id: number; ok: true; bytes: Uint8Array<ArrayBuffer> }
  | { id: number; ok: false; error: string };
