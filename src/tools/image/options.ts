// Encoder options for each output format, from the settings.

import { defaultOptions as avifDefaults } from '@jsquash/avif/meta.js';
import { defaultOptions as jpegDefaults } from '@jsquash/jpeg/meta.js';
import { defaultOptions as webpDefaults } from '@jsquash/webp/meta.js';
import type { OutputFormat } from './formats';
import type { Settings } from './settings';

export type JpegOptions = typeof jpegDefaults;
export type WebpOptions = typeof webpDefaults;
export type AvifOptions = typeof avifDefaults;

export interface PngOptions {
  level: number;
  interlace: boolean;
  optimiseAlpha: boolean;
}

export type EncodeOptions =
  | { format: 'jpeg'; options: JpegOptions }
  | { format: 'webp'; options: WebpOptions }
  | { format: 'avif'; options: AvifOptions }
  | { format: 'png'; options: PngOptions };

/** MozJPEG with its defaults (progressive, optimized Huffman tables, 4:2:0) at a quality. */
export function jpegOptions(quality: number): JpegOptions {
  return { ...jpegDefaults, quality };
}

/** libwebp at a quality, or lossless at its default effort. */
export function webpOptions(quality: number, lossless: boolean): WebpOptions {
  return lossless
    ? { ...webpDefaults, lossless: 1, quality: 75, exact: 0 }
    : { ...webpDefaults, quality };
}

/** libavif (AOM) at a quality and speed, 4:2:0, 8 bits. */
export function avifOptions(quality: number, speed: number): AvifOptions {
  return { ...avifDefaults, quality, speed };
}

/** OxiPNG at an optimization level. Transparent pixels may change color, which nobody sees. */
export function pngOptions(level: number): PngOptions {
  return { level, interlace: false, optimiseAlpha: true };
}

export function encodeOptions(format: OutputFormat, s: Settings): EncodeOptions {
  switch (format) {
    case 'jpeg':
      return { format, options: jpegOptions(s.jpegQuality) };
    case 'webp':
      return { format, options: webpOptions(s.webpQuality, s.webpLossless) };
    case 'avif':
      return { format, options: avifOptions(s.avifQuality, s.avifSpeed) };
    case 'png':
      return { format, options: pngOptions(s.pngLevel) };
  }
}
