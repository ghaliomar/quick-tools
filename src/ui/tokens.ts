/**
 * Design tokens. tokens.css defines each color as a CSS custom property
 * (`--bg`, `--fg`, ...) with these values; a unit test keeps the two in step.
 */
export const colorTokens = {
  bg: { light: '#fbfbf8', dark: '#111513' },
  fg: { light: '#1c2220', dark: '#e3e8e5' },
  muted: { light: '#5b6561', dark: '#a0aaa5' },
  rule: { light: '#e2e5df', dark: '#28302c' },
  accent: { light: '#0a7655', dark: '#52c79c' },
  'accent-soft': { light: '#e3f1ea', dark: '#17291f' },
  panel: { light: '#ffffff', dark: '#161b18' },
  'on-accent': { light: '#ffffff', dark: '#111513' },
  'control-border': { light: '#86908b', dark: '#626c67' },
  danger: { light: '#b42318', dark: '#f28b82' },
} as const;

export type ColorToken = keyof typeof colorTokens;
export type ColorScheme = 'light' | 'dark';

export const fontTokens = {
  serif:
    "'Iowan Old Style', 'Palatino Linotype', Palatino, Charter, 'Bitstream Charter', Georgia, serif",
  sans: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  mono: "ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
} as const;

export type FontToken = keyof typeof fontTokens;

/** `var(--name)` for a color token, for inline styles and canvas code. */
export function cssVar(token: ColorToken): string {
  return `var(--${token})`;
}

/** The current value of a color token on the page, as the browser resolved it. */
export function readToken(token: ColorToken, element: Element = document.documentElement): string {
  return getComputedStyle(element).getPropertyValue(`--${token}`).trim();
}

/**
 * Text and background pairs the components use. Every pair must reach 4.5:1
 * in both schemes.
 */
export const textPairs: readonly (readonly [text: ColorToken, background: ColorToken])[] = [
  ['fg', 'bg'],
  ['fg', 'panel'],
  ['fg', 'accent-soft'],
  ['muted', 'bg'],
  ['muted', 'panel'],
  ['muted', 'accent-soft'],
  ['accent', 'bg'],
  ['accent', 'panel'],
  ['accent', 'accent-soft'],
  ['on-accent', 'accent'],
  ['bg', 'fg'],
  ['danger', 'bg'],
  ['danger', 'panel'],
  ['danger', 'accent-soft'],
];

/**
 * Borders of form controls and the backgrounds they sit on. Each pair must
 * reach 3:1 in both schemes (WCAG 1.4.11).
 */
export const controlPairs: readonly (readonly [border: ColorToken, background: ColorToken])[] = [
  ['control-border', 'panel'],
  ['control-border', 'bg'],
  ['danger', 'panel'],
  ['danger', 'bg'],
];

/** Relative luminance of a `#rrggbb` color, as defined by WCAG 2. */
export function luminance(hex: string): number {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) throw new Error(`Not a #rrggbb color: ${hex}`);
  const [r, g, b] = match.slice(1).map((part) => {
    const value = parseInt(part, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio between two `#rrggbb` colors, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}
