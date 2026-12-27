// The recognition languages the site ships. Their data comes from the @tesseract.js-data
// packages (tessdata 4.0.0 best_int) and is copied at build time to ocr/lang/ (see
// vite.config.ts), so the page loads it from the site.

export const languages = [
  { code: 'eng', name: 'English', bytes: 2_952_873 },
  { code: 'fra', name: 'French', bytes: 707_406 },
  { code: 'ara', name: 'Arabic', bytes: 1_661_906 },
] as const;

export type LangCode = (typeof languages)[number]['code'];

/** Folder of the language files on the site, relative to the site root. */
export const LANG_DIR = 'ocr/lang/';

export function isLangCode(value: unknown): value is LangCode {
  return languages.some((l) => l.code === value);
}

/** The file Tesseract fetches for a language: `eng.traineddata.gz`. */
export function langFile(code: LangCode): string {
  return `${code}.traineddata.gz`;
}

/** The language file in its npm package, as `require.resolve` takes it. */
export function langSource(code: LangCode): string {
  return `@tesseract.js-data/${code}/4.0.0_best_int/${langFile(code)}`;
}

/** The language file's path on the site, relative to the site root. */
export function langPath(code: LangCode): string {
  return LANG_DIR + langFile(code);
}

/**
 * The languages as Tesseract takes them, such as `eng+ara`: in the order of `languages`, each
 * once. Empty when none is chosen.
 */
export function langString(codes: readonly LangCode[]): string {
  return languages
    .filter((l) => codes.includes(l.code))
    .map((l) => l.code)
    .join('+');
}

/** Names for a status line: "English and Arabic". */
export function langNames(codes: readonly LangCode[]): string {
  const names = languages.filter((l) => codes.includes(l.code)).map((l) => l.name);
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Megabytes, to one decimal place: "2.9 MB". */
export function megabytes(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}
