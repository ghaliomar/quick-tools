/**
 * Whether a file matches a list of accepted types, written as in a tool's
 * `fileTypes` or an `<input accept>`: `.ext`, `type/subtype` or `type/*`.
 * An empty list accepts every file.
 */
export function matchesAccept(
  file: Pick<File, 'name' | 'type'>,
  accept: readonly string[],
): boolean {
  if (accept.length === 0) return true;
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return accept.some((entry) => {
    const pattern = entry.trim().toLowerCase();
    if (pattern.startsWith('.')) return name.endsWith(pattern);
    if (pattern.endsWith('/*')) return type.startsWith(pattern.slice(0, -1));
    return type === pattern;
  });
}

/** Splits files into those that match `accept` and those that do not. */
export function splitByAccept<T extends Pick<File, 'name' | 'type'>>(
  files: readonly T[],
  accept: readonly string[],
): { accepted: T[]; rejected: T[] } {
  const accepted: T[] = [];
  const rejected: T[] = [];
  for (const file of files) (matchesAccept(file, accept) ? accepted : rejected).push(file);
  return { accepted, rejected };
}
