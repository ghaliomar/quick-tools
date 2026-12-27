// Share state in the URL hash: `#key=value&key2=value2`. Keys and values are
// percent-encoded with encodeURIComponent. A key without `=` (such as `#sign`)
// has the value ''. A `+` stays a plus sign; it is not read as a space.
//
// The QR Code and LaTeX pages read their links as `#text=<rest of the hash>`
// and `#tex=<rest of the hash>`, and a link typed by hand can hold a raw `&`
// (`#tex=\begin{pmatrix}a&b\end{pmatrix}`). The `rest` option keeps those links
// working: once that key appears, its value runs to the end of the hash.

export type HashState = Readonly<Record<string, string>>;

export interface HashOptions {
  /**
   * A key whose value runs to the end of the hash, `&` included. `formatHash`
   * writes it last.
   */
  rest?: string;
}

/** Percent-decodes, or returns the text as it is when it is not valid percent-encoding. */
function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/**
 * Reads a hash, with or without its leading `#`, into key-value pairs. Text
 * that is not valid percent-encoding (such as `100%`) is kept as it is. Empty
 * keys are skipped. When a key appears more than once, the first value counts.
 */
export function parseHash(hash: string, options: HashOptions = {}): Record<string, string> {
  const state: Record<string, string> = Object.create(null) as Record<string, string>;
  const body = hash.startsWith('#') ? hash.slice(1) : hash;
  let at = 0;
  while (at < body.length) {
    const amp = body.indexOf('&', at);
    const end = amp === -1 ? body.length : amp;
    const pair = body.slice(at, end);
    const eq = pair.indexOf('=');
    const key = decode(eq === -1 ? pair : pair.slice(0, eq));
    if (key && options.rest !== undefined && key === options.rest && eq !== -1) {
      if (!(key in state)) state[key] = decode(body.slice(at + eq + 1));
      break;
    }
    if (key && !(key in state)) state[key] = eq === -1 ? '' : decode(pair.slice(eq + 1));
    at = end + 1;
  }
  return state;
}

/**
 * Writes key-value pairs as a hash with its `#`, in the order given, except
 * that the `rest` key comes last. Entries that are undefined or null are left
 * out, and an empty value is written as the bare key. With nothing to write
 * the result is ''.
 */
export function formatHash(
  state: Readonly<Record<string, string | null | undefined>>,
  options: HashOptions = {},
): string {
  const entries = Object.entries(state).filter(
    (entry): entry is [string, string] =>
      entry[0] !== '' && entry[1] !== undefined && entry[1] !== null,
  );
  const rest = entries.findIndex(([key]) => key === options.rest);
  if (rest !== -1) entries.push(...entries.splice(rest, 1));
  const pairs = entries.map(
    ([key, value]) =>
      encodeURIComponent(key) + (value === '' ? '' : '=' + encodeURIComponent(value)),
  );
  return pairs.length ? '#' + pairs.join('&') : '';
}

/** The current page's hash state. */
export function readHash(
  options: HashOptions = {},
  loc: Pick<Location, 'hash'> = location,
): Record<string, string> {
  return parseHash(loc.hash, options);
}

export interface WriteHashOptions extends HashOptions {
  /** Add a history entry, so Back returns to the previous state. Default false. */
  push?: boolean;
}

/**
 * Puts state in the address bar without reloading. By default the current
 * history entry is replaced; its `history.state` is kept. Empty state removes
 * the hash, `#` included. Returns false when the browser refuses the change.
 */
export function writeHash(
  state: Readonly<Record<string, string | null | undefined>>,
  options: WriteHashOptions = {},
): boolean {
  const url = location.pathname + location.search + formatHash(state, options);
  try {
    if (options.push) history.pushState(history.state, '', url);
    else history.replaceState(history.state, '', url);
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
  options: HashOptions = {},
  loc: Pick<Location, 'origin' | 'pathname'> = location,
): string {
  return loc.origin + loc.pathname + formatHash(state, options);
}
