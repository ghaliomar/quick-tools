// Moving pages around the list: by one place, to the start or end, or to where they are dropped.

/**
 * Moves the selected positions one place earlier (delta < 0) or later (delta > 0), `steps`
 * times. Each run of selected pages swaps with the unselected page next to it, so runs keep
 * their order; a run already at the edge stays put, and so does a run stuck behind it.
 * Returns the new order as indices into the old one, or null when nothing would move.
 */
export function shiftSelection(
  n: number,
  selected: readonly number[],
  delta: number,
  steps = 1,
): number[] | null {
  const sel: boolean[] = Array.from({ length: n }, () => false);
  const order = Array.from({ length: n }, (_, i) => i);
  for (const k of selected) if (k >= 0 && k < n) sel[k] = true;
  const isSel = (i: number) => sel[order[i] ?? -1] === true;
  const swap = (i: number, j: number) => {
    const t = order[i] as number;
    order[i] = order[j] as number;
    order[j] = t;
  };
  let moved = false;
  for (let s = 0; s < steps; s++) {
    let any = false;
    if (delta < 0) {
      for (let i = 1; i < n; i++) {
        if (isSel(i) && !isSel(i - 1)) {
          swap(i, i - 1);
          any = true;
        }
      }
    } else {
      for (let i = n - 2; i >= 0; i--) {
        if (isSel(i) && !isSel(i + 1)) {
          swap(i, i + 1);
          any = true;
        }
      }
    }
    if (!any) break;
    moved = true;
  }
  return moved ? order : null;
}

/**
 * Where pages dropped on `targetId` go: before it, or before the first page after it that is
 * not being moved. Returns that page's id, or null for the end of the list.
 */
export function dropBeforeId<T>(
  ids: readonly T[],
  movingIds: readonly T[],
  targetId: T,
  before: boolean,
): T | null {
  if (before) return targetId;
  const moving = new Set(movingIds);
  const at = ids.indexOf(targetId);
  if (at < 0) return null;
  for (let i = at + 1; i < ids.length; i++) {
    const id = ids[i] as T;
    if (!moving.has(id)) return id;
  }
  return null;
}

/**
 * `ids` with `movingIds` (kept in their current order) moved to just before `beforeId` (null
 * for the end). When `beforeId` is itself being moved, they gather at its place. Returns null
 * when the order would not change.
 */
export function moveIdsBefore<T>(
  ids: readonly T[],
  movingIds: readonly T[],
  beforeId: T | null,
): T[] | null {
  const moving = new Set(movingIds);
  const list = ids.filter((id) => moving.has(id));
  const rest = ids.filter((id) => !moving.has(id));
  const line = beforeId === null ? ids.length : ids.indexOf(beforeId);
  if (line < 0) return null;
  const at = ids.slice(0, line).filter((id) => !moving.has(id)).length;
  const out = [...rest.slice(0, at), ...list, ...rest.slice(at)];
  return out.every((id, i) => id === ids[i]) ? null : out;
}

/** What screen readers hear after pages moved: their new positions (from 1) out of `total`. */
export function movedMessage(positions: readonly number[], total: number): string {
  const at = positions.filter((n) => n > 0).sort((a, b) => a - b);
  const n = at.length;
  const first = at[0];
  const last = at[n - 1];
  if (first === undefined || last === undefined) return '';
  const where =
    n === 1
      ? `Moved to position ${first}`
      : last - first === n - 1
        ? `${n} pages moved, now at positions ${first} to ${last}`
        : n <= 5
          ? `${n} pages moved, now at positions ${at.join(', ')}`
          : `${n} pages moved, the first now at position ${first}`;
  return `${where} of ${total}.`;
}
