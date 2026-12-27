// Image pages: the page size and where the image goes on it, and the EXIF orientation of
// phone photos, which PDF readers ignore.

export type ImagePageSize = 'a4' | 'letter' | 'image';

export interface ImageOptions {
  size: ImagePageSize;
  /** A 1 cm margin around the image. */
  margin: boolean;
}

/** Page sizes in points, portrait. */
export const PAGE_SIZES = { a4: [595.28, 841.89], letter: [612, 792] } as const;

/** 1 cm in points. */
export const MARGIN = 28.35;

/** US Letter for the United States, Canada and Mexico, A4 elsewhere. */
export function defaultPageSize(language: string): 'a4' | 'letter' {
  return /^en-(US|CA)$|^es-(MX|US)$/i.test(language) ? 'letter' : 'a4';
}

export interface ImagePlacement {
  /** Page width and height in points. */
  page: [number, number];
  /** The image's box on the page: x, y, width and height in points. */
  box: [number, number, number, number];
}

/**
 * Where an image of `width` by `height` CSS pixels (96 per inch) goes. It is placed whole
 * and centered within the margin, on a page turned to landscape when the image is wider than
 * tall; at its own size the page fits the image and the margin.
 */
export function placeImage(width: number, height: number, options: ImageOptions): ImagePlacement {
  const w = width * 0.75;
  const h = height * 0.75;
  const margin = options.margin ? MARGIN : 0;
  let page: [number, number];
  let scale: number;
  if (options.size === 'image') {
    page = [w + 2 * margin, h + 2 * margin];
    scale = 1;
  } else {
    const [pw, ph] = PAGE_SIZES[options.size];
    page = w > h ? [ph, pw] : [pw, ph];
    scale = Math.min((page[0] - 2 * margin) / w, (page[1] - 2 * margin) / h);
  }
  return {
    page,
    box: [(page[0] - w * scale) / 2, (page[1] - h * scale) / 2, w * scale, h * scale],
  };
}

/** The EXIF orientation (1 to 8) of a JPEG, or 1 when it has none. */
export function jpegOrientation(bytes: Uint8Array): number {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
  const at = (i: number) => bytes[i] ?? 0;
  let i = 2;
  while (i + 4 < bytes.length) {
    if (at(i) !== 0xff) return 1;
    // Fill bytes before a marker are allowed.
    while (i + 1 < bytes.length && at(i + 1) === 0xff) i++;
    const marker = at(i + 1);
    // Markers without a length.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      i += 2;
      continue;
    }
    const len = (at(i + 2) << 8) | at(i + 3);
    if (
      marker === 0xe1 &&
      at(i + 4) === 0x45 &&
      at(i + 5) === 0x78 &&
      at(i + 6) === 0x69 &&
      at(i + 7) === 0x66
    ) {
      const t = i + 10;
      const le = at(t) === 0x49;
      const u16 = (o: number) => (le ? at(o) | (at(o + 1) << 8) : (at(o) << 8) | at(o + 1));
      const u32 = (o: number) =>
        (le
          ? at(o) | (at(o + 1) << 8) | (at(o + 2) << 16) | (at(o + 3) << 24)
          : (at(o) << 24) | (at(o + 1) << 16) | (at(o + 2) << 8) | at(o + 3)) >>> 0;
      const ifd = t + u32(t + 4);
      const n = u16(ifd);
      for (let k = 0; k < n; k++) {
        const entry = ifd + 2 + k * 12;
        if (u16(entry) === 0x0112) {
          const v = u16(entry + 8);
          return v >= 1 && v <= 8 ? v : 1;
        }
      }
      return 1;
    }
    // Start of the image data: no EXIF before it.
    if (marker === 0xda) return 1;
    i += 2 + len;
  }
  return 1;
}
