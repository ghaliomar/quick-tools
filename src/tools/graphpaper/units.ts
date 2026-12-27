// Lengths, units and page sizes. Every length in the tool is kept in
// millimetres; the units setting only changes how lengths are shown and typed.

export type Unit = 'mm' | 'in';

export const MM_PER_IN = 25.4;
export const MM_PER_PT = 25.4 / 72;
/** PDF points per millimetre. */
export const PT_PER_MM = 72 / 25.4;

export type PageId = 'letter' | 'a4' | 'a3' | 'tabloid' | 'custom';

export interface PagePreset {
  label: string;
  /** Portrait size in millimetres. */
  mm: readonly [number, number];
  /** Portrait size in PDF points, as page sizes are usually given. */
  pt: readonly [number, number];
}

export const PAGE_PRESETS: Readonly<Record<Exclude<PageId, 'custom'>, PagePreset>> = {
  letter: { label: 'Letter', mm: [215.9, 279.4], pt: [612, 792] },
  a4: { label: 'A4', mm: [210, 297], pt: [595.28, 841.89] },
  a3: { label: 'A3', mm: [297, 420], pt: [841.89, 1190.55] },
  tabloid: { label: 'Tabloid', mm: [279.4, 431.8], pt: [792, 1224] },
};

/** Limits for a custom page side, in millimetres. */
export const CUSTOM_MIN = 50;
export const CUSTOM_MAX = 1200;

/** Letter and inches in the United States and Canada (and Mexico for Letter), A4 and mm elsewhere. */
export function defaultPage(language: string): 'letter' | 'a4' {
  return /^en-(US|CA)$|^es-(MX|US)$/i.test(language) ? 'letter' : 'a4';
}

export function defaultUnit(language: string): Unit {
  return /^en-(US|CA)$/i.test(language) ? 'in' : 'mm';
}

export function round(x: number, places: number): number {
  const f = 10 ** places;
  return Math.round(x * f) / f;
}

/** Digits kept when a length is shown in a unit. */
export const PLACES: Readonly<Record<Unit, number>> = { mm: 2, in: 4 };

/** A length in millimetres as a number in `unit`, rounded for display. */
export function toUnit(mm: number, unit: Unit): number {
  return round(unit === 'in' ? mm / MM_PER_IN : mm, PLACES[unit]);
}

export function fromUnit(value: number, unit: Unit): number {
  return unit === 'in' ? value * MM_PER_IN : value;
}

/** "5 mm" or "0.25 in". */
export function formatLength(mm: number, unit: Unit): string {
  return `${toUnit(mm, unit)} ${unit}`;
}

/**
 * A length as `5mm` or `0.25in`, for share links and file names. It is written
 * in `unit` when that is exact to four decimals, otherwise in the other unit
 * when that is exact, otherwise in millimetres with more digits.
 */
export function lengthToken(mm: number, unit: Unit): string {
  const exact = (u: Unit) => {
    const v = round(u === 'in' ? mm / MM_PER_IN : mm, 4);
    return Math.abs(fromUnit(v, u) - mm) < 1e-9 ? `${v}${u}` : null;
  };
  const other: Unit = unit === 'mm' ? 'in' : 'mm';
  return exact(unit) ?? exact(other) ?? `${round(mm, 6)}mm`;
}

const FACTORS: Readonly<Record<string, number>> = {
  mm: 1,
  cm: 10,
  in: MM_PER_IN,
  pt: MM_PER_PT,
};

/** Reads `5mm`, `0.25in`, `1cm` or `10pt`; a bare number is in `unit`. Returns millimetres or null. */
export function parseLength(text: string, unit: Unit): number | null {
  const m = /^\s*([0-9]*\.?[0-9]+)\s*(mm|cm|in|pt)?\s*$/i.exec(text);
  if (!m?.[1]) return null;
  const factor = FACTORS[(m[2] ?? unit).toLowerCase()] ?? 1;
  const mm = Number(m[1]) * factor;
  return Number.isFinite(mm) ? mm : null;
}

/**
 * Page size in millimetres and PDF points. The orientation turns preset pages;
 * a custom page keeps the width and height as given.
 */
export function pageSize(
  page: PageId,
  orientation: 'portrait' | 'landscape',
  custom: readonly [number, number],
): { mm: [number, number]; pt: [number, number] } {
  if (page === 'custom') {
    return { mm: [custom[0], custom[1]], pt: [custom[0] * PT_PER_MM, custom[1] * PT_PER_MM] };
  }
  const p = PAGE_PRESETS[page];
  const turn = (orientation === 'landscape') !== p.mm[0] > p.mm[1];
  const mm: [number, number] = turn ? [p.mm[1], p.mm[0]] : [p.mm[0], p.mm[1]];
  const pt: [number, number] = turn ? [p.pt[1], p.pt[0]] : [p.pt[0], p.pt[1]];
  return { mm, pt };
}
