// The color description of AVIF files the tool writes.

/**
 * Sets the `nclx` color box of an AVIF file, in place, to sRGB primaries (1) and the sRGB
 * transfer curve (13). libavif writes "unspecified" (2 and 2) for RGB input, which viewers
 * read as sRGB anyway; writing it out leaves no doubt. The matrix coefficients and range,
 * which describe how the encoder stored the image, are left as they are. A file without
 * an `nclx` box is returned unchanged.
 */
export function tagAvifSrgb<T extends Uint8Array>(bytes: T): T {
  // 'colr' followed by 'nclx', inside the item properties near the start of the file.
  const limit = Math.min(bytes.length - 16, 4096);
  for (let i = 4; i < limit; i++) {
    if (
      bytes[i] === 0x63 &&
      bytes[i + 1] === 0x6f &&
      bytes[i + 2] === 0x6c &&
      bytes[i + 3] === 0x72 &&
      bytes[i + 4] === 0x6e &&
      bytes[i + 5] === 0x63 &&
      bytes[i + 6] === 0x6c &&
      bytes[i + 7] === 0x78
    ) {
      bytes.set([0, 1, 0, 13], i + 8);
      return bytes;
    }
  }
  return bytes;
}
