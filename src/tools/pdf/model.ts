import { moveIdsBefore, shiftSelection } from './reorder';

// The page list: which pages, from which files, in which order, turned how far, and which are
// selected. Every change returns a new list and leaves the old one as it was, so earlier lists
// can be kept for undo.

/** A file that was added: a PDF, or an image that makes one page. */
export interface Source {
  id: number;
  name: string;
  kind: 'pdf' | 'image';
  /** Pages in the file (1 for an image). */
  count: number;
  /** Dot color, one of `sourceColors`. */
  color: string;
}

export interface PageEntry {
  id: number;
  source: number;
  /** Page number in its file, from 0. */
  index: number;
  /** Degrees added to the page's own rotation: 0, 90, 180 or 270. */
  rotation: number;
  selected: boolean;
}

export type Pages = readonly PageEntry[];

/** Dot colors for files, in the order files are added. */
export const sourceColors = [
  '#3a5fcd',
  '#d9480f',
  '#2b8a3e',
  '#ae3ec9',
  '#e67700',
  '#0b7285',
  '#c2255c',
  '#5c940d',
] as const;

const turn = (a: number) => ((a % 360) + 360) % 360;

export const selectedPages = (pages: Pages) => pages.filter((p) => p.selected);
export const selectedIds = (pages: Pages) => selectedPages(pages).map((p) => p.id);

export function rotatePages(pages: Pages, ids: readonly number[], by: number): PageEntry[] {
  const set = new Set(ids);
  return pages.map((p) => (set.has(p.id) ? { ...p, rotation: turn(p.rotation + by) } : p));
}

export function removePages(pages: Pages, ids: readonly number[]): PageEntry[] {
  const set = new Set(ids);
  return pages.filter((p) => !set.has(p.id));
}

/** Pages `ids` moved, in their order, to just before `beforeId` (null: the end); or null. */
export function movePagesBefore(
  pages: Pages,
  ids: readonly number[],
  beforeId: number | null,
): PageEntry[] | null {
  const order = moveIdsBefore(
    pages.map((p) => p.id),
    ids,
    beforeId,
  );
  if (!order) return null;
  const byId = new Map(pages.map((p) => [p.id, p]));
  return order.map((id) => byId.get(id) as PageEntry);
}

/**
 * Pages `ids` moved `steps` places earlier (delta -1) or later (+1), each run of them stepping
 * past its neighbour; or null when they cannot move that way.
 */
export function shiftPages(
  pages: Pages,
  ids: readonly number[],
  delta: number,
  steps = 1,
): PageEntry[] | null {
  const set = new Set(ids);
  const at: number[] = [];
  pages.forEach((p, i) => {
    if (set.has(p.id)) at.push(i);
  });
  const order = shiftSelection(pages.length, at, delta, steps);
  return order ? order.map((i) => pages[i] as PageEntry) : null;
}

/** Only `id` selected (none when `id` is null). */
export function selectOnly(pages: Pages, id: number | null): PageEntry[] {
  return pages.map((p) => (p.selected === (p.id === id) ? p : { ...p, selected: p.id === id }));
}

export function setAllSelected(pages: Pages, selected: boolean): PageEntry[] {
  return pages.map((p) => (p.selected === selected ? p : { ...p, selected }));
}

export function toggleSelected(pages: Pages, id: number): PageEntry[] {
  return pages.map((p) => (p.id === id ? { ...p, selected: !p.selected } : p));
}

/**
 * Selects the pages from `anchorId` to `id`. Without `add`, every other page is deselected.
 */
export function selectRange(pages: Pages, anchorId: number, id: number, add: boolean): PageEntry[] {
  const a = pages.findIndex((p) => p.id === anchorId);
  const b = pages.findIndex((p) => p.id === id);
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return pages.map((p, i) => {
    const selected = (i >= lo && i <= hi) || (add && p.selected);
    return p.selected === selected ? p : { ...p, selected };
  });
}

/**
 * The page counts shown on file chips: "3 pages", "2 of 5 pages", "image". Files with no page
 * left are not listed.
 */
export function chipCounts(
  sources: readonly Source[],
  pages: Pages,
): { source: Source; text: string }[] {
  const used = new Map<number, number>();
  for (const p of pages) used.set(p.source, (used.get(p.source) ?? 0) + 1);
  return sources.flatMap((source) => {
    const n = used.get(source.id);
    if (!n) return [];
    const text =
      source.kind === 'image'
        ? 'image'
        : n === source.count
          ? `${n} ${n === 1 ? 'page' : 'pages'}`
          : `${n} of ${source.count} pages`;
    return [{ source, text }];
  });
}

/** "12 pages · 3 selected", and the short form for narrow screens, "3 of 12". */
export function countText(pages: Pages): { full: string; short: string } {
  const n = pages.length;
  const sel = selectedPages(pages).length;
  if (!n) return { full: '', short: '' };
  return {
    full: `${n} ${n === 1 ? 'page' : 'pages'}${sel ? ` · ${sel} selected` : ''}`,
    short: sel ? `${sel} of ${n}` : String(n),
  };
}
