// The page's state and how it is saved.

import { starterSource } from './examples';
import {
  ENGINES,
  isLanguage,
  LANGUAGES,
  SKINS,
  THEMES,
  type Engine,
  type Language,
  type Skin,
  type Theme,
} from './languages';

/** Saved under `quick-tools:diagram`. */
export const STORAGE_TOOL = 'diagram';

/** Pause in typing before the preview updates, in milliseconds. */
export const RENDER_DELAY_MS = 500;

/** Longest source the page renders, in UTF-8 bytes. */
export const MAX_SOURCE_BYTES = 200 * 1024;

export const SCALES = [
  { value: '1', label: '1x' },
  { value: '2', label: '2x' },
  { value: '4', label: '4x' },
] as const;

export type Scale = (typeof SCALES)[number]['value'];

export const BACKGROUNDS = [
  { value: 'transparent', label: 'Transparent' },
  { value: 'white', label: 'White' },
] as const;

export type Background = (typeof BACKGROUNDS)[number]['value'];

export const ZOOMS = [
  { value: 'fit', label: 'Fit' },
  { value: '100', label: '100%' },
] as const;

export type Zoom = (typeof ZOOMS)[number]['value'];

export type Sources = Record<Language, string>;

export interface DiagramState {
  language: Language;
  /** The source of each language, as typed. */
  sources: Sources;
  skin: Skin;
  engine: Engine;
  theme: Theme;
  /** PNG scale. */
  scale: Scale;
  /** Background of PNG and PDF files. */
  background: Background;
  zoom: Zoom;
}

function starterSources(): Sources {
  return Object.fromEntries(LANGUAGES.map(({ value }) => [value, starterSource(value)])) as Sources;
}

export const DEFAULT_STATE: DiagramState = {
  language: 'wavedrom',
  sources: starterSources(),
  skin: 'default',
  engine: 'dot',
  theme: 'default',
  scale: '2',
  background: 'transparent',
  zoom: 'fit',
};

function pick<T extends string>(options: readonly { value: T }[], value: unknown, fallback: T): T {
  return options.some((option) => option.value === value) ? (value as T) : fallback;
}

/**
 * Reads saved state. Unknown or missing values keep their defaults; a missing
 * source keeps the language's starter example.
 */
export function parseSaved(value: unknown): DiagramState | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const saved = value as Record<string, unknown>;
  const rawSources =
    typeof saved.sources === 'object' && saved.sources !== null
      ? (saved.sources as Record<string, unknown>)
      : {};
  const sources = starterSources();
  for (const { value: language } of LANGUAGES) {
    const source = rawSources[language];
    if (typeof source === 'string') sources[language] = source;
  }
  return {
    language: isLanguage(saved.language) ? saved.language : DEFAULT_STATE.language,
    sources,
    skin: pick(SKINS, saved.skin, DEFAULT_STATE.skin),
    engine: pick(ENGINES, saved.engine, DEFAULT_STATE.engine),
    theme: pick(THEMES, saved.theme, DEFAULT_STATE.theme),
    scale: pick(SCALES, saved.scale, DEFAULT_STATE.scale),
    background: pick(BACKGROUNDS, saved.background, DEFAULT_STATE.background),
    zoom: pick(ZOOMS, saved.zoom, DEFAULT_STATE.zoom),
  };
}

/** The size of a text in UTF-8 bytes. */
export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** What a render depends on: the language, its source and its setting. */
export interface RenderInput {
  language: Language;
  source: string;
  /** The skin, engine or theme, depending on the language. */
  setting: string;
  dark: boolean;
}

export function renderInput(state: DiagramState, dark: boolean): RenderInput {
  const { language } = state;
  const setting =
    language === 'wavedrom' ? state.skin : language === 'dot' ? state.engine : state.theme;
  return { language, source: state.sources[language], setting, dark };
}

export function sameInput(a: RenderInput | null, b: RenderInput | null): boolean {
  return (
    a === b ||
    (!!a &&
      !!b &&
      a.language === b.language &&
      a.source === b.source &&
      a.setting === b.setting &&
      a.dark === b.dark)
  );
}
