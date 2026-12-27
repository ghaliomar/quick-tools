import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Reading and writing the golden files under tests/golden/<tool>/. Nothing here depends on a
// test runner, so unit tests of a port can load the same files.

/** Absolute path of tests/golden/. */
export const goldenRoot = dirname(fileURLToPath(import.meta.url));

/** True when the golden files are being rewritten (`npm run golden`) instead of checked. */
export const updating = !!process.env.GOLDEN_UPDATE;

/** Absolute path of a golden file, from a path relative to tests/golden/ such as `qr/url-M.json`. */
export function goldenPath(path: string): string {
  return join(goldenRoot, ...path.split('/'));
}

export function readGolden(path: string): string {
  return readFileSync(goldenPath(path), 'utf8');
}

export function readGoldenBytes(path: string): Uint8Array {
  return new Uint8Array(readFileSync(goldenPath(path)));
}

export function readGoldenJson<T = unknown>(path: string): T {
  return JSON.parse(readGolden(path)) as T;
}

/**
 * The text a value is stored as: JSON indented by two spaces, with arrays and objects that fit
 * in 100 columns kept on one line, and a final line break.
 */
export function jsonText(value: unknown): string {
  return formatJson(viaJson(value), '', 0) + '\n';
}

function flatJson(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(flatJson).join(', ') + ']';
  if (v !== null && typeof v === 'object') {
    const entries = Object.entries(v);
    if (!entries.length) return '{}';
    return '{ ' + entries.map(([k, x]) => JSON.stringify(k) + ': ' + flatJson(x)).join(', ') + ' }';
  }
  return JSON.stringify(v);
}

function formatJson(v: unknown, indent: string, prefix: number): string {
  const flat = flatJson(v);
  if (v === null || typeof v !== 'object' || indent.length + prefix + flat.length <= 100)
    return flat;
  const inner = indent + '  ';
  if (Array.isArray(v))
    return '[\n' + v.map((x) => inner + formatJson(x, inner, 0)).join(',\n') + '\n' + indent + ']';
  const entries = Object.entries(v).map(([k, x]) => {
    const key = JSON.stringify(k) + ': ';
    return inner + key + formatJson(x, inner, key.length);
  });
  return '{\n' + entries.join(',\n') + '\n' + indent + '}';
}

/** A value as it reads back from its JSON file (undefined properties dropped, and so on). */
export function viaJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function writeGolden(path: string, content: string | Uint8Array): void {
  const file = goldenPath(path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

/** Every file under tests/golden/<dir>/, as paths relative to tests/golden/ with `/`. */
export function listGolden(dir: string): string[] {
  const root = goldenPath(dir);
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(goldenRoot, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort();
}

export function removeGolden(path: string): void {
  rmSync(goldenPath(path), { force: true });
}

// An update run (`npm run golden`) stages what it records here, and tests/golden/staging.ts
// copies it into tests/golden/ only after the whole Playwright run has passed.

/** Where an update run stages its files: inside node_modules, which nothing checks or commits. */
export const stagingRoot = join(
  goldenRoot,
  '..',
  '..',
  'node_modules',
  '.cache',
  'quick-tools-golden',
);

/** Stages the files a spec recorded, and the list of every file it produces. */
export function stageGolden(
  dir: string,
  files: Map<string, string | Uint8Array>,
  expected: string[],
): void {
  for (const [path, content] of files) {
    const file = join(stagingRoot, 'files', ...path.split('/'));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  mkdirSync(stagingRoot, { recursive: true });
  writeFileSync(join(stagingRoot, `${dir}.list.json`), JSON.stringify(expected));
}

export function clearStaging(): void {
  rmSync(stagingRoot, { recursive: true, force: true });
}

/**
 * Copies the staged files into tests/golden/ and, in each tool folder that was recorded,
 * deletes the files the spec no longer produces. Returns the number of files copied.
 */
export function applyStaging(): number {
  if (!existsSync(stagingRoot)) return 0;
  let copied = 0;
  for (const entry of readdirSync(stagingRoot)) {
    if (!entry.endsWith('.list.json')) continue;
    const dir = entry.slice(0, -'.list.json'.length);
    const expected = new Set(
      JSON.parse(readFileSync(join(stagingRoot, entry), 'utf8')) as string[],
    );
    for (const path of expected) {
      const staged = join(stagingRoot, 'files', ...path.split('/'));
      if (!existsSync(staged)) continue;
      writeGolden(path, readFileSync(staged));
      copied++;
    }
    for (const path of listGolden(dir)) if (!expected.has(path)) removeGolden(path);
  }
  clearStaging();
  return copied;
}
