// Signatures and text placed on pages: keeping them on the page, moving and resizing them with
// a pointer or the keyboard, and moving them to another page. Positions are in view units of
// their page at scale 1 (see geometry.ts).

export interface Box2 {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Item extends Box2 {
  id: number;
  page: number;
  kind: 'image' | 'text';
  /** Text: font size in points. It follows the box when the box is resized. */
  size?: number;
}

export interface PageSize {
  width: number;
  height: number;
}

/** The smallest width an item can be made, in points. */
export const MIN_WIDTH = 8;
/** Text below this size gets a warning. */
export const SMALL_TEXT = 6;
/** Steps for the arrow keys, in points: without and with Shift. */
export const KEY_STEP = 1;
export const KEY_STEP_LARGE = 10;
/** How much + and - resize. */
export const KEY_SCALE = 1.1;

export type Corner = 'nw' | 'ne' | 'sw' | 'se';

/** `p` scaled down to fit on the page if it is larger, and moved onto it. */
export function clampToPage<T extends Item>(p: T, page: PageSize): T {
  const out = { ...p };
  for (const [side, limit] of [
    ['w', page.width],
    ['h', page.height],
  ] as const) {
    if (out[side] > limit) {
      const k = limit / out[side];
      out.w *= k;
      out.h *= k;
      if (out.size !== undefined) out.size *= k;
    }
  }
  out.x = Math.max(0, Math.min(page.width - out.w, out.x));
  out.y = Math.max(0, Math.min(page.height - out.h, out.y));
  return out;
}

/** True when two boxes share more than half of the smaller one. */
export function mostlyOverlaps(a: Box2, b: Box2): boolean {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return false;
  return w * h > 0.5 * Math.min(a.w * a.h, b.w * b.h);
}

/**
 * A new item does not land on another one on its page: while it covers most of one, it steps
 * down and to the right.
 */
export function avoidStacking<T extends Item>(p: T, others: readonly Item[], page: PageSize): T {
  let out = clampToPage(p, page);
  for (
    let tries = 0;
    tries < 20 && others.some((q) => q.page === out.page && mostlyOverlaps(q, out));
    tries++
  )
    out = clampToPage({ ...out, x: out.x + 14, y: out.y + 14 }, page);
  return out;
}

/** `start` dragged by (dx, dy), kept on the page. */
export function dragTo<T extends Item>(start: T, dx: number, dy: number, page: PageSize): T {
  return {
    ...start,
    x: Math.max(0, Math.min(page.width - start.w, start.x + dx)),
    y: Math.max(0, Math.min(page.height - start.h, start.y + dy)),
  };
}

/**
 * `start` resized by dragging `corner` by (dx, dy). The opposite corner stays where it is, the
 * proportions are kept, and the item stays on the page and at least MIN_WIDTH wide.
 */
export function resizeFromCorner<T extends Item>(
  start: T,
  corner: Corner,
  dx: number,
  dy: number,
  page: PageSize,
): T {
  const west = corner.includes('w');
  const north = corner.includes('n');
  const aspect = start.w / start.h;
  const ax = west ? start.x + start.w : start.x;
  const ay = north ? start.y + start.h : start.y;
  const px = (west ? start.x : start.x + start.w) + dx;
  const py = (north ? start.y : start.y + start.h) + dy;
  let w = Math.max(Math.abs(px - ax), Math.abs(py - ay) * aspect, MIN_WIDTH);
  const maxW = Math.min(west ? ax : page.width - ax, (north ? ay : page.height - ay) * aspect);
  w = Math.min(w, maxW);
  const h = w / aspect;
  const out = { ...start, w, h, x: west ? ax - w : ax, y: north ? ay - h : ay };
  if (start.size !== undefined) out.size = (start.size * w) / start.w;
  return out;
}

/** `p` made `factor` times larger around its center, kept on the page. */
export function scaleAround<T extends Item>(p: T, factor: number, page: PageSize): T {
  const cx = p.x + p.w / 2;
  const cy = p.y + p.h / 2;
  const aspect = p.w / p.h;
  const w = Math.max(MIN_WIDTH, p.w * factor);
  const out = { ...p, w, h: w / aspect };
  if (p.size !== undefined) out.size = (p.size * w) / p.w;
  out.x = cx - out.w / 2;
  out.y = cy - out.h / 2;
  return clampToPage(out, page);
}

/** `p` moved to another page, at the same relative place. */
export function moveToPage<T extends Item>(p: T, from: PageSize, to: PageSize, index: number): T {
  return clampToPage(
    { ...p, page: index, x: (p.x / from.width) * to.width, y: (p.y / from.height) * to.height },
    to,
  );
}

/** What a key does to a selected item, or null for keys it ignores. */
export type KeyAction =
  | { move: [number, number] }
  | { scale: number }
  | { page: 1 | -1 }
  | { remove: true }
  | { deselect: true };

export function keyAction(key: string, shift: boolean): KeyAction | null {
  const step = shift ? KEY_STEP_LARGE : KEY_STEP;
  switch (key) {
    case 'ArrowLeft':
      return { move: [-step, 0] };
    case 'ArrowRight':
      return { move: [step, 0] };
    case 'ArrowUp':
      return { move: [0, -step] };
    case 'ArrowDown':
      return { move: [0, step] };
    case '+':
    case '=':
      return { scale: KEY_SCALE };
    case '-':
    case '_':
      return { scale: 1 / KEY_SCALE };
    case 'PageUp':
      return { page: -1 };
    case 'PageDown':
      return { page: 1 };
    case 'Delete':
    case 'Backspace':
      return { remove: true };
    case 'Escape':
      return { deselect: true };
    default:
      return null;
  }
}

/** Where an item is, for screen readers. */
export function describePosition(p: Box2, page: PageSize): string {
  return `${Math.round((p.x / page.width) * 100)}% from the left, ${Math.round((p.y / page.height) * 100)}% from the top`;
}

/** The size of a new signature: 180 points wide at most, and at most 40% of the page width. */
export function signatureSize(aspect: number, page: PageSize, fit?: { w: number; h: number }) {
  let w = Math.min(180, page.width * 0.4);
  if (fit) w = Math.min(fit.w, fit.h * aspect);
  return { w, h: w / aspect };
}

export const round1 = (x: number) => Math.round(x * 10) / 10;
