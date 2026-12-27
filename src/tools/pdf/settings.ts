import { defaultPageSize, type ImagePageSize } from './images';
import type { SplitMode } from './ranges';

// Split and image options, saved in localStorage under quick-tools:pdf in the shape the
// legacy page used: { splitMode, everyN, ranges, imgSize, imgMargin }, with everyN as the text
// of its field. Files are never stored.

export interface PdfOptions {
  splitMode: SplitMode;
  /** Pages per file for "every few pages"; null while the field is empty. */
  everyN: number | null;
  ranges: string;
  imgSize: ImagePageSize;
  imgMargin: boolean;
}

export function defaultOptions(language: string): PdfOptions {
  return {
    splitMode: 'each',
    everyN: 2,
    ranges: '',
    imgSize: defaultPageSize(language),
    imgMargin: true,
  };
}

const splitModes: readonly SplitMode[] = ['each', 'every', 'ranges'];
const sizes: readonly ImagePageSize[] = ['a4', 'letter', 'image'];

/** Saved options over the defaults; anything unreadable keeps its default. */
export function parseSaved(value: unknown, fallback: PdfOptions): PdfOptions | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const v = value as Record<string, unknown>;
  const out = { ...fallback };
  if (splitModes.includes(v.splitMode as SplitMode)) out.splitMode = v.splitMode as SplitMode;
  const n = typeof v.everyN === 'number' ? v.everyN : parseInt(String(v.everyN ?? ''), 10);
  if (Number.isInteger(n) && n >= 1) out.everyN = n;
  if (typeof v.ranges === 'string') out.ranges = v.ranges;
  if (sizes.includes(v.imgSize as ImagePageSize)) out.imgSize = v.imgSize as ImagePageSize;
  out.imgMargin = v.imgMargin !== false;
  return out;
}

export function toSaved(o: PdfOptions) {
  return {
    splitMode: o.splitMode,
    everyN: o.everyN === null ? '' : String(o.everyN),
    ranges: o.ranges,
    imgSize: o.imgSize,
    imgMargin: o.imgMargin,
  };
}
