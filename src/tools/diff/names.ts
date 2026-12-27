// File names for the patch header and the downloaded .patch file.

/**
 * The file names in the patch header: the opened files' names, or "original" and "changed".
 * Equal names get the a/ and b/ prefixes that `patch -p1` expects.
 */
export function patchNames(nameA: string, nameB: string): { a: string; b: string } {
  const a = nameA || 'original';
  const b = nameB || 'changed';
  return a === b ? { a: 'a/' + a, b: 'b/' + b } : { a, b };
}

/** The name of the downloaded patch: the changed file's name (or else the original's) with `.patch`. */
export function patchFileName(nameA: string, nameB: string): string {
  const base = (nameB || nameA || 'changes').replace(/\.[^.]*$/, '') || 'changes';
  return base + '.patch';
}
