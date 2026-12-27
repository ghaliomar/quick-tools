// Operations on RGBA pixels: EXIF orientation, cropping and filling transparent areas.

/** RGBA pixels, 4 bytes each, row by row; the shape of `ImageData`. */
export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** A new `Pixels` of the given size, as `ImageData` when it exists (in browsers and workers). */
export function makePixels(
  data: Uint8ClampedArray<ArrayBuffer>,
  width: number,
  height: number,
): Pixels {
  return typeof ImageData === 'undefined'
    ? { data, width, height }
    : new ImageData(data, width, height);
}

/**
 * Pixels turned upright according to an EXIF orientation (1 to 8). Orientation 1 returns the
 * input unchanged.
 */
export function applyOrientation(image: Pixels, orientation: number): Pixels {
  if (orientation <= 1 || orientation > 8) return image;
  const { width: w, height: h } = image;
  const swap = orientation >= 5;
  const outW = swap ? h : w;
  const outH = swap ? w : h;
  const src = new Uint32Array(image.data.buffer, image.data.byteOffset, w * h);
  const outData = new Uint8ClampedArray(outW * outH * 4);
  const out = new Uint32Array(outData.buffer);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let dx: number;
      let dy: number;
      switch (orientation) {
        case 2:
          dx = w - 1 - x;
          dy = y;
          break;
        case 3:
          dx = w - 1 - x;
          dy = h - 1 - y;
          break;
        case 4:
          dx = x;
          dy = h - 1 - y;
          break;
        case 5:
          dx = y;
          dy = x;
          break;
        case 6:
          dx = h - 1 - y;
          dy = x;
          break;
        case 7:
          dx = h - 1 - y;
          dy = w - 1 - x;
          break;
        default:
          dx = y;
          dy = w - 1 - x;
          break;
      }
      out[dy * outW + dx] = src[y * w + x] ?? 0;
    }
  }
  return makePixels(outData, outW, outH);
}

/** A rectangle cut out of the pixels. */
export function crop(image: Pixels, x: number, y: number, width: number, height: number): Pixels {
  if (x === 0 && y === 0 && width === image.width && height === image.height) return image;
  const out = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row++) {
    const start = ((y + row) * image.width + x) * 4;
    out.set(image.data.subarray(start, start + width * 4), row * width * 4);
  }
  return makePixels(out, width, height);
}

/** True when any pixel is not fully opaque. */
export function hasTransparency(image: Pixels): boolean {
  const d = image.data;
  for (let i = 3; i < d.length; i += 4) if (d[i] !== 255) return true;
  return false;
}

/** Blends the pixels onto white in place and makes them opaque. */
export function fillWhite(image: Pixels): void {
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] ?? 255;
    if (a === 255) continue;
    const k = 255 - a;
    d[i] = ((d[i] ?? 0) * a + 255 * k) / 255;
    d[i + 1] = ((d[i + 1] ?? 0) * a + 255 * k) / 255;
    d[i + 2] = ((d[i + 2] ?? 0) * a + 255 * k) / 255;
    d[i + 3] = 255;
  }
}
