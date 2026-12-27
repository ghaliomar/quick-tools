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
  // Paper: what sits on a white page in both schemes, such as a PDF page or a signature pad.
  paper: { light: '#ffffff', dark: '#ffffff' },
  'paper-fg': { light: '#1c2220', dark: '#1c2220' },
  'paper-muted': { light: '#5b6561', dark: '#5b6561' },
  'paper-accent': { light: '#0a7655', dark: '#0a7655' },
  'paper-accent-soft': { light: '#e3f1ea', dark: '#e3f1ea' },
  'paper-rule': { light: '#e2e5df', dark: '#e2e5df' },
  'paper-border': { light: '#86908b', dark: '#86908b' },
  'paper-danger': { light: '#b42318', dark: '#b42318' },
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
  ['paper-fg', 'paper'],
  ['paper-fg', 'paper-accent-soft'],
  ['paper-fg', 'paper-rule'],
  ['paper-muted', 'paper'],
  ['paper-accent', 'paper'],
  ['paper-accent', 'paper-accent-soft'],
  ['paper-danger', 'paper'],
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
  ['paper-border', 'paper'],
  ['paper-accent', 'paper'],
  ['paper-danger', 'paper'],
  // The outline of a sheet of paper against the page around it.
  ['paper-border', 'bg'],
];
