// The view and options, saved in localStorage under quick-tools:diff. The texts are not saved.
import { storageKey } from '../../shared/storage';
import type { CompareOptions, InlineMode } from './compare';
import type { View } from './rows';

export const STORAGE_KEY = storageKey('diff');

export type Context = '3' | '10' | '25' | 'all';

/** The saved shape, unchanged from the page before the port. */
export interface Settings {
  view: View;
  inline: InlineMode;
  context: Context;
  ignWs: boolean;
  ignCase: boolean;
  ignBlank: boolean;
}

export const inlineModes: readonly InlineMode[] = ['words', 'chars', 'none'];
export const contexts: readonly Context[] = ['3', '10', '25', 'all'];

/** Below this width the unified view is the default, as side by side columns get too narrow. */
export const NARROW_WIDTH = 760;

export function defaultSettings(width: number): Settings {
  return {
    view: width < NARROW_WIDTH ? 'uni' : 'sbs',
    inline: 'words',
    context: '3',
    ignWs: false,
    ignCase: false,
    ignBlank: false,
  };
}

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/**
 * Saved settings, or undefined for a value that is not an object. Unknown values fall back to
 * the defaults one by one; a saved state without a view means side by side, at any width.
 */
export function parseSettings(value: unknown): Settings | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const s = value as Record<string, unknown>;
  return {
    view: pick(s.view, ['sbs', 'uni'], 'sbs'),
    inline: pick(s.inline, inlineModes, 'words'),
    context: pick(s.context, contexts, '3'),
    ignWs: !!s.ignWs,
    ignCase: !!s.ignCase,
    ignBlank: !!s.ignBlank,
  };
}

export function contextLines(context: Context): number {
  return context === 'all' ? Infinity : Number(context);
}

export function compareOptions(s: Settings): CompareOptions {
  return {
    ignoreWhitespace: s.ignWs,
    ignoreCase: s.ignCase,
    ignoreBlankLines: s.ignBlank,
    inline: s.inline,
  };
}
