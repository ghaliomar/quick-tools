// The page's state, how it is saved and shared, and what it asks MathJax for.

import { parseHash, shareUrl, type HashOptions } from '../../shared/hash';

/** Saved under this key with the same JSON shape as the page before the port. */
export const STORAGE_TOOL = 'latex';

/** Share links put the equation after `#tex=`, and it runs to the end of the hash. */
export const HASH_OPTIONS: HashOptions = { rest: 'tex' };

/** Pause in typing before the preview updates, in milliseconds. */
export const RENDER_DELAY_MS = 700;

/**
 * TeX size commands, from smallest to largest, with their size relative to
 * normal text in LaTeX (14.4 pt for \\Large in a 10 pt document). The empty
 * string is normal size.
 */
export const SIZES = [
  { value: '', label: 'normal', scale: 1 },
  { value: '\\large', label: 'large', scale: 1.2 },
  { value: '\\Large', label: 'Large', scale: 1.44 },
  { value: '\\LARGE', label: 'LARGE', scale: 1.728 },
  { value: '\\huge', label: 'huge', scale: 2.074 },
  { value: '\\Huge', label: 'Huge', scale: 2.488 },
] as const;

export type Size = (typeof SIZES)[number]['value'];

export interface LatexState {
  /** The equation as typed, spaces and line breaks included. */
  tex: string;
  size: Size;
  /** Text style (as in running text) instead of display style. */
  inline: boolean;
}

export const DEFAULT_STATE: LatexState = { tex: '', size: '\\Large', inline: false };

function isSize(value: unknown): value is Size {
  return SIZES.some((size) => size.value === value);
}

/**
 * Reads saved state: `{ tex, size, inline }`. A missing or unknown size keeps
 * the default, a missing equation is empty, and `inline` is read as a boolean.
 */
export function parseSaved(value: unknown): LatexState | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const saved = value as Record<string, unknown>;
  return {
    tex: typeof saved.tex === 'string' ? saved.tex : '',
    size: isSize(saved.size) ? saved.size : DEFAULT_STATE.size,
    inline: Boolean(saved.inline),
  };
}

/** How much larger than normal text a size is. */
export function sizeScale(size: Size): number {
  return SIZES.find((option) => option.value === size)?.scale ?? 1;
}

/**
 * The equation in a `#tex=` link, or undefined when the hash has none. A bare
 * `#tex` without `=` is not a link, as before the port.
 */
export function texFromHash(hash: string): string | undefined {
  const body = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!/(^|&)tex=/.test(body)) return undefined;
  return parseHash(hash, HASH_OPTIONS).tex;
}

/** State at page load: the saved state, with the equation from a share link if there is one. */
export function initialState(saved: LatexState, hash: string): LatexState {
  const tex = texFromHash(hash);
  return tex === undefined ? saved : { ...saved, tex };
}

/** A link to the page with the equation in the hash. */
export function shareLink(tex: string, loc: Pick<Location, 'origin' | 'pathname'>): string {
  return shareUrl({ tex }, HASH_OPTIONS, loc);
}

export interface MathInput {
  /** The equation, trimmed. */
  tex: string;
  /** Display style; false renders in text style. */
  display: boolean;
}

/**
 * What to hand MathJax for the current state, or null when the equation is
 * blank. The size is not part of the TeX: a size command in front of the
 * equation would break top-level environments such as align, so the drawing
 * is scaled with `sizeScale` instead.
 */
export function mathInput(state: LatexState): MathInput | null {
  const tex = state.tex.trim();
  if (!tex) return null;
  return { tex, display: !state.inline };
}
