import type { ImageOptions } from '../images';
import type { FillRequest, FillResult } from '../sign/types';
import type { BuildItem, OpenFormResult, OpenResult, PageImage } from './types';

// Messages between the page and the writer's worker.

export type WriterRequest =
  | { id: number; op: 'open'; source: number; bytes: Uint8Array }
  | { id: number; op: 'close'; source: number }
  | { id: number; op: 'addImage'; image: number; data: PageImage }
  | { id: number; op: 'build'; items: readonly BuildItem[]; options: ImageOptions }
  | { id: number; op: 'openForm'; source: number; bytes: Uint8Array }
  | { id: number; op: 'fill'; source: number; request: FillRequest };

export type WriterReply =
  /** Sent once when the worker has started. */
  | { ready: true }
  | {
      id: number;
      ok: true;
      value: OpenResult | OpenFormResult | FillResult | Uint8Array<ArrayBuffer>;
    }
  | { id: number; ok: false; error: string };
