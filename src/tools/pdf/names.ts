// File names for saved PDFs and ZIPs, and the labels pages show.

/** A file name without its extension. */
export function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, '');
}

/**
 * The name used when the name field is empty: the file's own name when every page comes from
 * files with one name (with "-edited" once pages are left out or turned), "combined" for pages
 * from several files, and "document" with no pages.
 */
export function defaultName(
  pages: readonly { name: string; sourceCount: number; rotation: number }[],
): string {
  const first = pages[0];
  if (!first) return 'document';
  const names = new Set(pages.map((p) => p.name));
  if (names.size > 1) return 'combined';
  const edited = pages.length < first.sourceCount || pages.some((p) => p.rotation);
  return baseName(first.name) + (edited ? '-edited' : '');
}

/**
 * The start of every saved file's name: what was typed, or the default, without a ".pdf"
 * ending and with characters that file systems refuse replaced by "-".
 */
export function outputBase(typed: string, fallback: string): string {
  return (typed.trim() || fallback || 'document')
    .replace(/\.pdf$/i, '')
    .replace(/[\\/:*?"<>|]+/g, '-');
}

/**
 * The name of one file of a split: "base-p3.pdf" for one page, "base-p2-5.pdf" for a run of
 * pages, "base-part.pdf" otherwise. `group` holds positions from 0.
 */
export function groupName(base: string, group: readonly number[]): string {
  const a = (group[0] ?? 0) + 1;
  const b = (group[group.length - 1] ?? 0) + 1;
  const contiguous = group.length === b - a + 1;
  const pages = group.length === 1 ? `p${a}` : contiguous ? `p${a}-${b}` : 'part';
  return `${base}-${pages}.pdf`;
}

/** A name not in `seen` (which it is then added to): "x.pdf", then "x (2).pdf", "x (3).pdf". */
export function uniqueName(name: string, seen: Set<string>): string {
  const stem = name.replace(/\.pdf$/i, '');
  let out = name;
  for (let k = 2; seen.has(out); k++) out = `${stem} (${k}).pdf`;
  seen.add(out);
  return out;
}

/** The label under a page: the file name, and the page number for a PDF. */
export function pageLabel(name: string, kind: 'pdf' | 'image', index: number): string {
  return kind === 'image' ? name : `${name} · p. ${index + 1}`;
}

/** The label with the rotation, as a tooltip. */
export function pageTitle(label: string, rotation: number): string {
  return label + (rotation ? ` · rotated ${rotation}°` : '');
}
