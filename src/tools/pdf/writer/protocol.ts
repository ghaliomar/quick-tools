import type { ImageOptions } from '../images';
import type { BuildItem, OpenResult, PageImage } from './types';

// Messages between the page and the writer's worker.

export type WriterRequest =
  | { id: number; op: 'open'; source: number; bytes: Uint8Array }
  | { id: number; op: 'close'; source: number }
  | { id: number; op: 'addImage'; image: number; data: PageImage }
  | { id: number; op: 'build'; items: readonly BuildItem[]; options: ImageOptions };

export type WriterReply =
  /** Sent once when the worker has started. */
  | { ready: true }
  | { id: number; ok: true; value: OpenResult | Uint8Array<ArrayBuffer> }
  | { id: number; ok: false; error: string };
