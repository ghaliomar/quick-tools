// The recognized text as the page shows it, copies it and saves it, and the names of the
// saved files.

export interface PageText {
  /** "Page 3" for a PDF page, the file name for an image. */
  label: string;
  text: string;
}

/**
 * Bidirectional formatting characters: the marks (LRM, RLM, ALM), embeddings, overrides and
 * isolates. Tesseract puts marks around Arabic lines on mixed pages.
 */
const BIDI_CONTROLS = /[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g;

/**
 * Tesseract's text for one page, tidied: no direction marks, no spaces at line ends, at most
 * one blank line in a row, nothing before the first line or after the last. The characters
 * stay in the order Tesseract gives them (logical order, also for Arabic).
 */
export function tidyText(raw: string): string {
  return raw
    .replace(BIDI_CONTROLS, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\n+$/g, '');
}

/**
 * The language to tag a line with: "ar" when its first letter is Arabic. dir="auto" takes a
 * line's direction from its first strong character, which for text is its first letter, so
 * the tag and the direction agree.
 */
export function lineLanguage(line: string): 'ar' | undefined {
  const first = /\p{L}/u.exec(line)?.[0];
  return first && /\p{Script=Arabic}/u.test(first) ? 'ar' : undefined;
}

/** The marker line before a page's text when there are several pages. */
export function pageMarker(label: string): string {
  return `--- ${label} ---`;
}

/**
 * The text of every page, as Copy and Download give it. With `markers` (the default for
 * several pages), each page's text follows a marker line such as "--- Page 2 ---"; without,
 * the pages' text alone. Ends with a line break unless empty.
 */
export function assembleText(pages: readonly PageText[], markers = pages.length > 1): string {
  if (!pages.length) return '';
  const body = !markers
    ? pages
        .map((p) => p.text)
        .filter(Boolean)
        .join('\n\n')
    : pages
        .map((p) => (p.text ? `${pageMarker(p.label)}\n\n${p.text}` : pageMarker(p.label)))
        .join('\n\n');
  return body ? `${body}\n` : '';
}

/** A file name without its extension: "scan.v2.pdf" gives "scan.v2". */
export function baseName(name: string): string {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  return base.trim() || 'ocr';
}

/**
 * Names of the saved files: `<name>.txt` and `<name>-ocr.pdf` for one file, `ocr.txt` and
 * `ocr.pdf` for several images.
 */
export function outputNames(files: readonly string[]): { txt: string; pdf: string } {
  if (files.length !== 1) return { txt: 'ocr.txt', pdf: 'ocr.pdf' };
  const base = baseName(files[0] ?? '');
  return { txt: `${base}.txt`, pdf: `${base}-ocr.pdf` };
}
