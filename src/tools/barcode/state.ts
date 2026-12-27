// Saved state, in the shape the page used before the port: format, values,
// sizes and add-ons by format, and the form fields by their old element ids,
// with text fields as strings. The label list is saved on its own.

import { validHex } from '../../shared/color.ts';
import { storageKey } from '../../shared/storage.ts';
import { FORMAT_ORDER, isFormat } from './formats.ts';
import { defaultSheet, GEOMETRY_KEYS, sheetPreset, type SheetGeometry } from './sheet.ts';
import type { Format } from './types.ts';

export const STORAGE_KEY = storageKey('barcode');
/** The label list, kept apart so that a long one cannot stop the settings being saved. */
export const BATCH_KEY = storageKey('barcode', 'batch');

export const DPI_CHOICES = [96, 300, 600, 1200] as const;
export type Dpi = (typeof DPI_CHOICES)[number];

export interface Size {
  /** Bar width, mm. */
  x: number;
  /** Bar height, mm. */
  h: number;
}

export type ByFormat<T> = Partial<Record<Format, T>>;

export interface BarcodeState {
  format: Format;
  data: ByFormat<string>;
  sizes: ByFormat<Size>;
  addon: ByFormat<string>;
  showText: boolean;
  quiet: boolean;
  fg: string;
  bg: string;
  transparent: boolean;
  dpi: Dpi;
  c39check: boolean;
  bearer: boolean;
  /** A preset id, or 'custom'. */
  sheet: string;
  geometry: SheetGeometry;
  copies: number;
  startAt: number;
  skipBad: boolean;
  outlines: boolean;
}

/** What `localStorage` holds under `quick-tools:barcode`. */
export interface SavedState {
  format: Format;
  data: ByFormat<string>;
  sizes: ByFormat<Size>;
  addon: ByFormat<string>;
  fields: Record<string, string | boolean>;
}

function presetGeometry(id: string): SheetGeometry {
  const preset = sheetPreset(id) ?? sheetPreset('l7160');
  if (!preset) throw new Error('The default label sheet is missing');
  return { ...preset.geometry };
}

export function defaultState(language = ''): BarcodeState {
  const sheet = defaultSheet(language);
  return {
    format: 'code128',
    data: {},
    sizes: {},
    addon: {},
    showText: true,
    quiet: true,
    fg: '#000000',
    bg: '#ffffff',
    transparent: false,
    dpi: 300,
    c39check: false,
    bearer: true,
    sheet,
    geometry: presetGeometry(sheet),
    copies: 1,
    startAt: 1,
    skipBad: true,
    outlines: false,
  };
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** A saved number read with parseFloat, so "12mm" is 12. The old page's number inputs dropped such values. */
function fieldNumber(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

/** A whole number of at least 1, as the old page read copies and the starting label. */
function fieldCount(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? Math.trunc(v) : typeof v === 'string' ? parseInt(v, 10) : NaN;
  return n >= 1 ? n : fallback;
}

/**
 * Reads saved state. Only well-formed entries for known formats are kept, so
 * an edited or outdated store cannot put other types into the fields.
 */
export function parseSaved(value: unknown, language = ''): BarcodeState {
  const state = defaultState(language);
  if (!isObject(value)) return state;
  const data = isObject(value.data) ? value.data : {};
  const addon = isObject(value.addon) ? value.addon : {};
  const sizes = isObject(value.sizes) ? value.sizes : {};
  for (const k of FORMAT_ORDER) {
    const d = data[k];
    if (typeof d === 'string') state.data[k] = d;
    const a = addon[k];
    if (typeof a === 'string') state.addon[k] = a;
    const z = sizes[k];
    if (isObject(z)) {
      const x = Number(z.x);
      const h = Number(z.h);
      if (x > 0 && h > 0 && Number.isFinite(x) && Number.isFinite(h)) state.sizes[k] = { x, h };
    }
  }
  if (isFormat(value.format)) state.format = value.format;
  const f = isObject(value.fields) ? value.fields : {};
  const flag = (key: string, fallback: boolean) => (key in f ? !!f[key] : fallback);
  state.showText = flag('showText', state.showText);
  state.quiet = flag('quiet', state.quiet);
  state.transparent = flag('transparent', state.transparent);
  state.c39check = flag('c39check', state.c39check);
  state.bearer = flag('bearer', state.bearer);
  state.skipBad = flag('skipBad', state.skipBad);
  state.outlines = flag('outlines', state.outlines);
  if (typeof f.fg === 'string') state.fg = validHex(f.fg) ?? '#000000';
  if (typeof f.bg === 'string') state.bg = validHex(f.bg) ?? '#ffffff';
  const dpi = fieldNumber(f.dpi);
  state.dpi = DPI_CHOICES.find((d) => d === dpi) ?? 300;
  const knownSheet =
    typeof f.sheet === 'string' && (f.sheet === 'custom' || sheetPreset(f.sheet) !== undefined);
  if (knownSheet) state.sheet = f.sheet as string;
  if (f.paper === 'a4' || f.paper === 'letter') state.geometry.paper = f.paper;
  for (const key of GEOMETRY_KEYS) {
    if (key === 'paper' || !(key in f)) continue;
    state.geometry[key] = fieldNumber(f[key]);
  }
  // An unknown sheet falls back to the default preset and its layout, as before.
  if ('sheet' in f && !knownSheet) state.geometry = presetGeometry(state.sheet);
  if ('copies' in f) state.copies = fieldCount(f.copies, 1);
  if ('startAt' in f) state.startAt = fieldCount(f.startAt, 1);
  return state;
}

const text = (n: number | null) => (n === null ? '' : String(n));

/** The state in the saved shape. `value` is the current format's value as shown. */
export function toSaved(state: BarcodeState, value: string, size: Size): SavedState {
  const g = state.geometry;
  return {
    format: state.format,
    data: { ...state.data, [state.format]: value },
    sizes: { ...state.sizes, [state.format]: size },
    addon: state.addon,
    fields: {
      showText: state.showText,
      quiet: state.quiet,
      fg: state.fg,
      bg: state.bg,
      transparent: state.transparent,
      dpi: String(state.dpi),
      c39check: state.c39check,
      bearer: state.bearer,
      sheet: state.sheet,
      copies: String(state.copies),
      startAt: String(state.startAt),
      skipBad: state.skipBad,
      outlines: state.outlines,
      paper: g.paper,
      cols: text(g.cols),
      rows: text(g.rows),
      lw: text(g.lw),
      lh: text(g.lh),
      mt: text(g.mt),
      ml: text(g.ml),
      gx: text(g.gx),
      gy: text(g.gy),
    },
  };
}

/**
 * The label list: from its own key, or from `fields.batch`, where an earlier
 * version of the page kept it.
 */
export function savedList(stored: string | null, saved: unknown): string {
  if (stored !== null) return stored;
  if (isObject(saved) && isObject(saved.fields) && typeof saved.fields.batch === 'string') {
    return saved.fields.batch;
  }
  return '';
}
