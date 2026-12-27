// What Fill & sign remembers, under quick-tools:pdf:sign as the legacy page kept it: the
// typed-signature style and the ink, { font, ink }. Names, values and signatures are never
// stored.

export interface SignatureFont {
  /** Saved value. */
  id: string;
  /** Shown in the style menu. */
  label: string;
  /** CSS font-family. */
  family: string;
}

/** Handwriting fonts bundled with the page (from npm, served by this site). */
export const signatureFonts: readonly SignatureFont[] = [
  { id: 'dancing-script', label: 'Dancing Script', family: '"Dancing Script"' },
  { id: 'great-vibes', label: 'Great Vibes', family: '"Great Vibes"' },
  { id: 'caveat', label: 'Caveat', family: 'Caveat' },
];

export const inks = [
  { value: '#111111', label: 'Black' },
  { value: '#1d3d9e', label: 'Blue' },
] as const;

export type Ink = (typeof inks)[number]['value'];

export interface SignStyle {
  font: string;
  ink: Ink;
}

export const defaultStyle: SignStyle = { font: 'dancing-script', ink: '#111111' };

/**
 * The saved style over the defaults. The legacy page saved a CSS font family of a system font;
 * those are not bundled, so they fall back to the default font.
 */
export function parseStyle(value: unknown): SignStyle | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const v = value as Record<string, unknown>;
  const font = signatureFonts.find((f) => f.id === v.font)?.id ?? defaultStyle.font;
  const ink = inks.find((i) => i.value === v.ink)?.value ?? defaultStyle.ink;
  return { font, ink };
}

export const fontFamily = (id: string) =>
  (signatureFonts.find((f) => f.id === id) ?? signatureFonts[0])?.family ?? 'cursive';
