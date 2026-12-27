// Line endings, byte order marks and the text each side stands for.

export type LineEndings = 'LF' | 'CRLF' | 'CR' | 'mixed' | 'none';
export type LineBreak = 'LF' | 'CRLF' | 'CR';

const BOM = '\ufeff';

/**
 * Text without a leading byte order mark and with every line break as LF. Lines are compared
 * in this form; line endings and the mark are reported separately and kept in the patch.
 */
export function normalize(text: string): string {
  return text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
}

function count(text: string, pattern: RegExp): number {
  return text.match(pattern)?.length ?? 0;
}

/** The line break style of a text: one style, 'mixed', or 'none' when it has no line breaks. */
export function lineEndings(text: string): LineEndings {
  const crlf = count(text, /\r\n/g);
  const cr = count(text, /\r(?!\n)/g);
  const lf = count(text, /\n/g) - crlf;
  const kinds = (crlf ? 1 : 0) + (cr ? 1 : 0) + (lf ? 1 : 0);
  if (!kinds) return 'none';
  if (kinds > 1) return 'mixed';
  return crlf ? 'CRLF' : cr ? 'CR' : 'LF';
}

/** The most common line break in a text, for text that mixes styles. */
export function dominantEnding(text: string): LineBreak {
  const crlf = count(text, /\r\n/g);
  const cr = count(text, /\r(?!\n)/g);
  const lf = count(text, /(^|[^\r])\n/g);
  return crlf >= lf && crlf >= cr ? 'CRLF' : cr > lf ? 'CR' : 'LF';
}

/** The lines of a text, and whether it ends with a line break. */
export function splitLines(text: string): { lines: string[]; eol: boolean } {
  const normal = normalize(text);
  if (normal === '') return { lines: [], eol: false };
  const lines = normal.split('\n');
  const eol = lines[lines.length - 1] === '';
  if (eol) lines.pop();
  return { lines, eol };
}

/** A file opened on one side: its exact text, and the text shown in the text box. */
export interface OpenedFile {
  raw: string;
  endings: LineEndings;
  dominant: LineBreak;
  bom: boolean;
  /** What the text box holds: no byte order mark, and LF line breaks as text boxes keep them. */
  shown: string;
}

export function openedFile(raw: string): OpenedFile {
  return {
    raw,
    endings: lineEndings(raw),
    dominant: dominantEnding(raw),
    bom: raw.startsWith(BOM),
    shown: raw.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n'),
  };
}

/**
 * The text a side stands for. Without a file it is the text box. With a file it is the file's
 * exact text, or, once the box has been edited, the box with the file's line break style and
 * byte order mark put back. A file that mixes styles cannot keep each line's own ending through
 * an edit, so edited text uses its most common one.
 */
export function sideText(box: string, file: OpenedFile | null): string {
  if (!file) return box;
  if (box === file.shown) return file.raw;
  if (box === '') return '';
  const style = file.endings === 'mixed' ? file.dominant : file.endings;
  const nl = style === 'CRLF' ? '\r\n' : style === 'CR' ? '\r' : '\n';
  return (file.bom ? BOM : '') + (nl === '\n' ? box : box.replace(/\n/g, nl));
}

/** Tags shown after a file name for what a text box hides: CRLF or CR line breaks, and a BOM. */
export function fileTags(file: OpenedFile): string[] {
  const tags: string[] = [];
  if (file.endings === 'mixed') tags.push('mixed line endings');
  else if (file.endings === 'CRLF' || file.endings === 'CR') tags.push(file.endings);
  if (file.bom) tags.push('BOM');
  return tags;
}
