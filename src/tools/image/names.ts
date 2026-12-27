// Names of saved files: the input's base name with the new extension, made unique within a batch.

/** `IMG_0042.HEIC` with `jpg` becomes `IMG_0042.jpg`. A name without an extension keeps all of it. */
export function outputName(input: string, extension: string): string {
  const dot = input.lastIndexOf('.');
  const base = dot > 0 ? input.slice(0, dot) : input;
  return `${base || 'image'}.${extension}`;
}

/**
 * The names made unique, in order: a repeated name gets `-2`, `-3` before its extension.
 * Names are compared without regard to case, as on most file systems.
 */
export function uniqueNames(names: readonly string[]): string[] {
  const taken = new Set(names.map((n) => n.toLowerCase()));
  const seen = new Set<string>();
  return names.map((name) => {
    const key = name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      return name;
    }
    const dot = name.lastIndexOf('.');
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    for (let n = 2; ; n++) {
      const candidate = `${base}-${n}${ext}`;
      const ckey = candidate.toLowerCase();
      if (!seen.has(ckey) && !taken.has(ckey)) {
        seen.add(ckey);
        return candidate;
      }
    }
  });
}
