// The PDF writer as the pages see it: open files, then build new PDFs from their pages and
// from images (Arrange pages), or read a form and save a filled and signed copy (Fill & sign).
// The pages talk to it through these interfaces only, so the library behind it can change.

import type { ImageOptions } from '../images';
import type { FillRequest, FillResult, FormInfo } from '../sign/types';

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

export type OpenFormResult =
  { ok: true; pageCount: number; form: FormInfo } | Extract<OpenResult, { ok: false }>;

/** The writer of Fill & sign: one document at a time, saved whole. */
export interface FormWriter extends PdfWriter {
  /** Reads a PDF and its form, and keeps the file as `source` for `fill`. */
  openForm(source: number, bytes: Uint8Array): Promise<OpenFormResult>;
  /** A copy of `source` with the fields filled, items placed and, on request, flattened. */
  fill(source: number, request: FillRequest): Promise<FillResult>;
}
