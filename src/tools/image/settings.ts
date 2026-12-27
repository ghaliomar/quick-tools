// The settings form, saved in localStorage under quick-tools:image. Files are never saved.

import { storageKey } from '../../shared/storage';
import { outputFormats, type InputFormat, type OutputFormat } from './formats';

export const STORAGE_KEY = storageKey('image');

export type FormatChoice = 'same' | OutputFormat;
export type ResizeMode = 'none' | 'fit' | 'percent' | 'exact';

export interface Settings {
  format: FormatChoice;
  /** 0 to 100. */
  jpegQuality: number;
  /** 0 to 100. */
  webpQuality: number;
  webpLossless: boolean;
  /** 0 to 100. */
  avifQuality: number;
  /** 0 (slowest, smallest) to 10 (fastest). */
  avifSpeed: number;
  /** OxiPNG optimization level, 0 to 6. */
  pngLevel: number;
  resize: ResizeMode;
  /** Pixels; null leaves the side free when fitting. */
  width: number | null;
  height: number | null;
  /** 1 to 1000. */
  percent: number;
  enlarge: boolean;
  /** Remove metadata without re-encoding. */
  stripOnly: boolean;
}

export const resizeModes: readonly ResizeMode[] = ['none', 'fit', 'percent', 'exact'];

export const MAX_SIDE = 30000;

export const defaultSettings: Settings = {
  format: 'same',
  jpegQuality: 80,
  webpQuality: 80,
  webpLossless: false,
  avifQuality: 55,
  avifSpeed: 7,
  pngLevel: 2,
  resize: 'none',
  width: null,
  height: null,
  percent: 50,
  enlarge: false,
  stripOnly: false,
};

function int(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
    ? value
    : fallback;
}

function side(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_SIDE
    ? value
    : null;
}

/** Saved settings, or undefined for a value that is not an object. Bad values fall back one by one. */
export function parseSettings(value: unknown): Settings | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const s = value as Record<string, unknown>;
  const d = defaultSettings;
  const formats: readonly FormatChoice[] = ['same', ...outputFormats];
  return {
    format: formats.includes(s.format as FormatChoice) ? (s.format as FormatChoice) : d.format,
    jpegQuality: int(s.jpegQuality, 0, 100, d.jpegQuality),
    webpQuality: int(s.webpQuality, 0, 100, d.webpQuality),
    webpLossless: typeof s.webpLossless === 'boolean' ? s.webpLossless : d.webpLossless,
    avifQuality: int(s.avifQuality, 0, 100, d.avifQuality),
    avifSpeed: int(s.avifSpeed, 0, 10, d.avifSpeed),
    pngLevel: int(s.pngLevel, 0, 6, d.pngLevel),
    resize: resizeModes.includes(s.resize as ResizeMode) ? (s.resize as ResizeMode) : d.resize,
    width: side(s.width),
    height: side(s.height),
    percent: int(s.percent, 1, 1000, d.percent),
    enlarge: typeof s.enlarge === 'boolean' ? s.enlarge : d.enlarge,
    stripOnly: typeof s.stripOnly === 'boolean' ? s.stripOnly : d.stripOnly,
  };
}

/** The format a file is saved in. "Same as input" saves HEIC files as JPEG, which can't be written here. */
export function outputFormatFor(input: InputFormat, choice: FormatChoice): OutputFormat {
  if (choice !== 'same') return choice;
  return input === 'heic' ? 'jpeg' : input;
}

/** True for formats whose metadata can be removed without re-encoding. */
export function canStrip(input: InputFormat): boolean {
  return input === 'jpeg' || input === 'png' || input === 'webp';
}
