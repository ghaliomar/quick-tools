// Settings saved in localStorage under quick-tools:ocr: languages, layout, auto-rotate and the
// skip setting. Files and recognized text are not saved.
import { storageKey } from '../../shared/storage';
import { isLangCode, type LangCode } from './langs';

export const STORAGE_KEY = storageKey('ocr');

/** Layout presets, each a Tesseract page segmentation mode. */
export const layouts = [
  { value: 'auto', label: 'Automatic', psm: '3' },
  { value: 'column', label: 'Single column', psm: '4' },
  { value: 'block', label: 'Single block', psm: '6' },
  { value: 'line', label: 'Single line', psm: '7' },
  { value: 'sparse', label: 'Sparse text', psm: '11' },
] as const;

export type Layout = (typeof layouts)[number]['value'];

export interface OcrSettings {
  langs: LangCode[];
  layout: Layout;
  autoRotate: boolean;
  skipText: boolean;
}

export const defaultSettings: OcrSettings = {
  langs: ['eng'],
  layout: 'auto',
  autoRotate: true,
  skipText: false,
};

/** The Tesseract page segmentation mode for a layout. */
export function psmFor(layout: Layout): string {
  return layouts.find((l) => l.value === layout)?.psm ?? '3';
}

/**
 * Saved settings, or undefined for a value that is not an object. Unknown values fall back to
 * the defaults one by one; a list with no known language means English.
 */
export function parseSettings(value: unknown): OcrSettings | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const s = value as Record<string, unknown>;
  const langs = Array.isArray(s.langs) ? [...new Set(s.langs.filter(isLangCode))] : [];
  return {
    langs: langs.length ? langs : [...defaultSettings.langs],
    layout: layouts.some((l) => l.value === s.layout)
      ? (s.layout as Layout)
      : defaultSettings.layout,
    autoRotate: typeof s.autoRotate === 'boolean' ? s.autoRotate : defaultSettings.autoRotate,
    skipText: typeof s.skipText === 'boolean' ? s.skipText : defaultSettings.skipText,
  };
}
