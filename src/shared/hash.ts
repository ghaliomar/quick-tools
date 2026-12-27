// Share state in the URL hash: `#key=value&key2=value2`. Keys and values are
// percent-encoded with encodeURIComponent, so links made by the older pages
// (`#text=...`, `#tex=...`) read the same way. A key without `=` (such as
// `#sign`) has the value ''. A `+` stays a plus sign; it is not read as a space.

export type HashState = Readonly<Record<string, string>>;

function decode(part: string): string | undefined {
  try {
    return decodeURIComponent(part);
  } catch {
    return undefined;
  }
}

/**
 * Reads a hash, with or without its leading `#`, into key-value pairs. Pairs
 * whose key or value is not valid percent-encoding are skipped, as are empty
 * keys. When a key appears more than once, the first value counts.
 */
export function parseHash(hash: string): Record<string, string> {
  const state: Record<string, string> = Object.create(null) as Record<string, string>;
  const body = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!body) return state;
  for (const pair of body.split('&')) {
    const eq = pair.indexOf('=');
    const key = decode(eq === -1 ? pair : pair.slice(0, eq));
    const value = eq === -1 ? '' : decode(pair.slice(eq + 1));
    if (!key || value === undefined || key in state) continue;
    state[key] = value;
  }
  return state;
}

/**
 * Writes key-value pairs as a hash with its `#`, in the order given. Entries
 * that are undefined or null are left out, and an empty value is written as
 * the bare key. With nothing to write the result is ''.
 */
export function formatHash(state: Readonly<Record<string, string | null | undefined>>): string {
  const pairs: string[] = [];
  for (const [key, value] of Object.entries(state)) {
    if (value === undefined || value === null || !key) continue;
    pairs.push(encodeURIComponent(key) + (value === '' ? '' : '=' + encodeURIComponent(value)));
  }
  return pairs.length ? '#' + pairs.join('&') : '';
}

/** The current page's hash state. */
export function readHash(loc: Pick<Location, 'hash'> = location): Record<string, string> {
  return parseHash(loc.hash);
}

export interface WriteHashOptions {
  /** Add a history entry, so Back returns to the previous state. Default false. */
  push?: boolean;
}

/**
 * Puts state in the address bar without reloading. By default the current
 * history entry is replaced. Empty state removes the hash, `#` included.
 * Returns false when the browser refuses the change.
 */
export function writeHash(
  state: Readonly<Record<string, string | null | undefined>>,
  options: WriteHashOptions = {},
): boolean {
  const url = location.pathname + location.search + formatHash(state);
  try {
    if (options.push) history.pushState(null, '', url);
    else history.replaceState(null, '', url);
    return true;
  } catch {
    return false;
  }
}

/** Removes the hash from the address bar without adding a history entry. */
export function clearHash(): boolean {
  return writeHash({});
}

/** A link to the current page (without its query string) with the given state, for share links. */
export function shareUrl(
  state: Readonly<Record<string, string | null | undefined>>,
  loc: Pick<Location, 'origin' | 'pathname'> = location,
): string {
  return loc.origin + loc.pathname + formatHash(state);
}
