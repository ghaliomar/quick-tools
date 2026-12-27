// The PDF writer as the page sees it: open files, then build new PDFs from their pages and
// from images. The page talks to it through this interface only, so the library behind it
// can change; Fill & sign (#32, #33) is meant to add its operations here as well.

import type { ImageOptions } from '../images';

/** An image ready to be put on a page: PNG or JPEG bytes and its size in CSS pixels. */
export interface PageImage {
  bytes: Uint8Array;
  type: 'png' | 'jpg';
  width: number;
  height: number;
}

/** One page of the output, in order. */
export type BuildItem =
  /** Page `index` (from 0) of the open PDF `source`, turned by `rotation` degrees more. */
  | { source: number; index: number; rotation: number }
  /** An image, on a page of its own. Items with the same `image` key share one copy. */
  | { image: number; rotation: number };

export type OpenResult =
  | { ok: true; pageCount: number }
  /** `encrypted`: password or editing restrictions; `damaged`: the file could not be read. */
  | { ok: false; reason: 'encrypted' | 'damaged'; message: string };

export interface PdfWriter {
  /** Reads a PDF and keeps it as `source` for later builds. */
  open(source: number, bytes: Uint8Array): Promise<OpenResult>;
  /** Forgets a source. */
  close(source: number): void;
  /** Keeps an image as `image` for later builds. */
  addImage(image: number, data: PageImage): void;
  /** One PDF made of `items`. */
  build(items: readonly BuildItem[], options: ImageOptions): Promise<Uint8Array<ArrayBuffer>>;
}
