// Saved settings in localStorage. Every tool keeps its state under
// `quick-tools:<tool>` (and, for data kept apart, `quick-tools:<tool>:<part>`).
// Storage can be missing, blocked (private modes, disabled cookies) or full, so
// nothing here throws: reads return a fallback and writes return false.

const PREFIX = 'quick-tools:';

/** The storage key for a tool, or for a separate part of its state. */
export function storageKey(tool: string, part?: string): string {
  return PREFIX + tool + (part ? ':' + part : '');
}

/** `localStorage`, or null where reading the property itself throws or it does not exist. */
export function defaultStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * The stored value parsed as JSON, or undefined when there is none, storage is
 * unavailable or the text is not valid JSON. An empty string counts as none, as
 * it did in the pages before the move to shared helpers.
 */
export function readJson(key: string, storage = defaultStorage()): unknown {
  try {
    const text = storage?.getItem(key);
    return text ? (JSON.parse(text) as unknown) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Loads a tool's saved state. `parse` checks the stored value and returns it in
 * the shape the tool expects, or undefined to reject it; the fallback is
 * returned when nothing usable is stored.
 */
export function loadState<T>(
  key: string,
  fallback: T,
  parse: (value: unknown) => T | undefined,
  storage = defaultStorage(),
): T {
  const value = readJson(key, storage);
  if (value === undefined || value === null) return fallback;
  try {
    return parse(value) ?? fallback;
  } catch {
    return fallback;
  }
}

/** Saves a value as JSON. Returns false when storage is unavailable or full. */
export function saveState(key: string, value: unknown, storage = defaultStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/**
 * Saves the first of several candidates that fits, for state that can be
 * trimmed when storage is full (for example without a large pasted table, then
 * without the text). Returns the index of the candidate saved. When none fits,
 * the key is removed so that a reload does not bring back older state, and the
 * result is -1.
 */
export function saveFirstFitting(
  key: string,
  candidates: readonly unknown[],
  storage = defaultStorage(),
): number {
  for (const [i, candidate] of candidates.entries()) {
    if (saveState(key, candidate, storage)) return i;
  }
  removeState(key, storage);
  return -1;
}

/** Plain text stored as is (not JSON), or the fallback. An empty string is kept. */
export function loadText(key: string, fallback: string, storage = defaultStorage()): string {
  try {
    return storage?.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

export interface SaveTextOptions {
  /**
   * Remove the key when the text does not fit, so that a reload does not bring
   * back an older version. Default false.
   */
  removeOnFailure?: boolean;
}

/** Stores plain text as is. Returns false when storage is unavailable or full. */
export function saveText(
  key: string,
  text: string,
  options: SaveTextOptions = {},
  storage = defaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, text);
    return true;
  } catch {
    if (options.removeOnFailure) removeState(key, storage);
    return false;
  }
}

/** Removes a key. Returns false when storage is unavailable. */
export function removeState(key: string, storage = defaultStorage()): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
