// Which pages a run recognizes, and the size each page image is drawn at.
import { parseRanges } from '../../shared/ranges';

/** Largest file the page opens. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
/** Most PDF pages recognized in one run. */
export const MAX_PAGES = 500;
/** PDF pages are drawn at this resolution for recognition. */
export const PDF_DPI = 300;
/**
 * "Skip pages that already have text" skips a page only when its text has at least this many
 * characters besides spaces, so a footer such as "Scanned with PhoneScan" does not count.
 */
export const MIN_EXISTING_TEXT = 100;
/**
 * Largest image the page opens, in pixels. Decoding takes 4 bytes a pixel, so larger images
 * are refused before they are decoded.
 */
export const MAX_IMAGE_PIXELS = 100_000_000;
/** Longest side of a page image, in pixels. Larger images and pages are scaled down. */
export const MAX_SIDE = 10_000;
/** Most pixels in a page image: the largest canvas Safari draws. */
export const MAX_AREA = 4096 * 4096;

export type PagePick =
  { pages: number[]; error?: undefined } | { error: string; pages?: undefined };

/**
 * The pages (from 0, in order, each once) that a page range such as "1-3, 5" picks from
 * `count` pages. An empty field picks every page. More than MAX_PAGES is an error.
 */
export function pickPages(spec: string, count: number): PagePick {
  let pages: number[];
  if (!spec.trim()) pages = Array.from({ length: count }, (_, i) => i);
  else {
    const parsed = parseRanges(spec, count);
    if (parsed.error !== undefined) return { error: parsed.error };
    pages = [...new Set(parsed.groups.flat())].sort((a, b) => a - b);
  }
  if (pages.length > MAX_PAGES)
    return {
      error: `That is ${pages.length} pages, and one run takes up to ${MAX_PAGES}. Pick fewer with a page range such as 1-${MAX_PAGES}.`,
    };
  return { pages };
}

/**
 * The scale (at most `scale`) at which a `width` by `height` image fits within MAX_SIDE on
 * each side and MAX_AREA in all, and the whole-pixel size it then has.
 */
export function fitScale(
  width: number,
  height: number,
  scale = 1,
): { scale: number; width: number; height: number } {
  const s = Math.min(
    scale,
    MAX_SIDE / width,
    MAX_SIDE / height,
    Math.sqrt(MAX_AREA / (width * height)),
  );
  return {
    scale: s,
    width: Math.max(1, Math.floor(width * s)),
    height: Math.max(1, Math.floor(height * s)),
  };
}
