// The three diagram languages and their settings.

export const LANGUAGES = [
  { value: 'wavedrom', label: 'WaveDrom' },
  { value: 'dot', label: 'Graphviz' },
  { value: 'mermaid', label: 'Mermaid' },
] as const;

export type Language = (typeof LANGUAGES)[number]['value'];

export function isLanguage(value: unknown): value is Language {
  return LANGUAGES.some((language) => language.value === value);
}

export function languageLabel(language: Language): string {
  return LANGUAGES.find((option) => option.value === language)?.label ?? language;
}

/** WaveDrom skins for timing diagrams. The dark skin is used for the preview in dark mode. */
export const SKINS = [
  { value: 'default', label: 'Default' },
  { value: 'narrow', label: 'Narrow' },
  { value: 'lowkey', label: 'Low key' },
] as const;

export type Skin = (typeof SKINS)[number]['value'];

/** Graphviz layout engines. */
export const ENGINES = [
  { value: 'dot', label: 'dot (layers)' },
  { value: 'neato', label: 'neato (springs)' },
  { value: 'fdp', label: 'fdp (forces)' },
  { value: 'sfdp', label: 'sfdp (forces, large graphs)' },
  { value: 'circo', label: 'circo (circles)' },
  { value: 'twopi', label: 'twopi (radial)' },
  { value: 'osage', label: 'osage (clusters)' },
  { value: 'patchwork', label: 'patchwork (squares)' },
] as const;

export type Engine = (typeof ENGINES)[number]['value'];

/** Mermaid themes for downloads. The preview uses the dark theme in dark mode. */
export const THEMES = [
  { value: 'default', label: 'Default' },
  { value: 'neutral', label: 'Neutral' },
  { value: 'forest', label: 'Forest' },
  { value: 'base', label: 'Base' },
] as const;

export type Theme = (typeof THEMES)[number]['value'];

/** File extensions the page opens, and the language each one picks. */
export const EXTENSIONS: Readonly<Record<string, Language>> = {
  '.json': 'wavedrom',
  '.json5': 'wavedrom',
  '.dot': 'dot',
  '.gv': 'dot',
  '.mmd': 'mermaid',
  '.mermaid': 'mermaid',
};

/** The language for a file name, or null when its extension is not one the page opens. */
export function languageForFile(name: string): Language | null {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return null;
  return EXTENSIONS[name.slice(dot).toLowerCase()] ?? null;
}

/** A file's name without its extension, for the names of downloads. */
export function baseName(name: string): string {
  const dot = name.lastIndexOf('.');
  const base = (dot > 0 ? name.slice(0, dot) : name).trim();
  return base || 'diagram';
}
