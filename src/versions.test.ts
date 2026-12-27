// The README and the LICENSE-*.txt files name exact versions of the libraries in the build.
// These tests compare each of those versions with the copy package-lock.json installs at the
// top level (node_modules/<name>), so a dependency update that leaves the text behind fails.
import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

/** package-lock.json's `packages`: paths such as `node_modules/tslib` with their versions. */
type LockPackages = Record<string, { version?: string }>;

const lockPackages = (JSON.parse(read('package-lock.json')) as { packages: LockPackages }).packages;

/** The version the QR Code generator's vendored file was copied from. */
const vendoredQr = /at tag v(\d+\.\d+\.\d+)/.exec(
  read('src/vendor/qrcodegen/qrcodegen.ts').slice(0, 600),
)?.[1];

/**
 * Names the text uses for npm packages, when they differ from the package name. A target is a
 * path under node_modules/: `tslib` is the top-level copy, `fast-png/node_modules/pako` a
 * nested one. A list means the version applies to each package in it.
 */
const packageNames: Record<string, string | string[]> = {
  'pdf.js': 'pdfjs-dist',
  WaveDrom: 'wavedrom',
  'viz.js': '@viz-js/viz',
  Mermaid: 'mermaid',
  DOMPurify: 'dompurify',
  jsPDF: 'jspdf',
  'DuckDB-Wasm': '@duckdb/duckdb-wasm',
  'duckdb-wasm': '@duckdb/duckdb-wasm',
  'brotli.js': 'brotli',
  jsdiff: 'diff',
  'Apache Arrow': 'apache-arrow',
  // libheif-js publishes libheif's build under libheif's own version number.
  libheif: 'libheif-js',
  // "from `@tesseract.js-data/eng`, `fra` and `ara` 1.0.0"
  ara: ['@tesseract.js-data/eng', '@tesseract.js-data/fra', '@tesseract.js-data/ara'],
};

/** Names for one file only, where a claim means a nested copy. */
const fileNames: Record<string, Record<string, string>> = {
  // "fast-png bundles pako 2.2.0": its own copy, not the top-level pako.
  'src/tools/diagram/LICENSE-jspdf.txt': { pako: 'fast-png/node_modules/pako' },
};

/** Names of the vendored QR Code generator, checked against its file. */
const vendoredNames = new Set([
  "Project Nayuki's QR Code generator library",
  'Project Nayuki QR Code generator',
]);

/**
 * Names in the README followed by a version that is not an npm package's: code compiled into
 * a package, whose version the package's own files state.
 */
const notOnNpm = new Set(['Graphviz', 'Expat', 'libde265', 'DuckDB']);

/** Names of more than one word, which the claim pattern takes whole. */
const longNames = [...Object.keys(packageNames), ...vendoredNames]
  .filter((name) => name.includes(' '))
  .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

/**
 * `name 1.2.3` claims: the name is a link text, inline code, one of `longNames` or a word,
 * followed by the version with an optional `v`. `before` is the text of the line up to the
 * claim.
 */
function claims(text: string): { name: string; version: string; before: string }[] {
  const prose = text.replace(/^```[\s\S]*?^```/gm, '');
  const claim = new RegExp(
    '(?:\\[`?([^\\]`]+)`?\\]\\([^)]*\\)|`([^`]+)`|(' +
      [...longNames, '[A-Za-z@][\\w.@/-]*'].join('|') +
      '))\\s+v?(\\d+\\.\\d+\\.\\d+)(?![\\w.])',
    'g',
  );
  return [...prose.matchAll(claim)].map((m) => ({
    name: m[1] ?? m[2] ?? m[3] ?? '',
    version: m[4] ?? '',
    before: prose.slice(prose.lastIndexOf('\n', m.index) + 1, m.index),
  }));
}

const versionAt = (lock: LockPackages, target: string) => lock[`node_modules/${target}`]?.version;

/**
 * The packages a `@fontsource` claim covers: each top-level `@fontsource/<font>` package
 * whose font name appears on the line before the claim, as in "Dancing Script, Great Vibes
 * and Caveat ([`@fontsource`](...) 6.0.1)".
 */
function fontsourceTargets(lock: LockPackages, before: string): string[] {
  const line = before.toLowerCase();
  return Object.keys(lock)
    .filter((path) => /^node_modules\/@fontsource\/[^/]+$/.test(path))
    .map((path) => path.slice('node_modules/'.length))
    .filter((pkg) => line.includes(pkg.slice('@fontsource/'.length).replace(/-/g, ' ')));
}

/**
 * Problems with the version claims in one file. In the README every name must be known: a
 * package, a name in `packageNames`, the vendored QR Code generator or a name in `notOnNpm`.
 * In a LICENSE file, names that are none of these (Graphviz, libpng and so on) are left alone.
 */
function versionProblems(
  file: string,
  text: string,
  lock: LockPackages,
  strict: boolean,
): string[] {
  const problems: string[] = [];
  for (const { name, version, before } of claims(text)) {
    if (vendoredNames.has(name)) {
      if (version !== vendoredQr) {
        problems.push(`${file} names ${name} ${version}, but src/vendor/ holds ${vendoredQr}`);
      }
      continue;
    }
    let targets: string[];
    if (name === '@fontsource') {
      targets = fontsourceTargets(lock, before);
      if (!targets.length) problems.push(`${file}: no @fontsource font named before ${version}`);
    } else {
      const mapped = fileNames[file]?.[name] ?? packageNames[name] ?? name;
      targets = typeof mapped === 'string' ? [mapped] : mapped;
    }
    const known = targets.filter((target) => versionAt(lock, target) !== undefined);
    if (known.length < targets.length) {
      const isPackage = name in packageNames || name in (fileNames[file] ?? {});
      if (isPackage || (strict && !notOnNpm.has(name))) {
        problems.push(
          `${file} names "${name}" ${version}, which is not installed at node_modules/${targets.join(', ')}: ` +
            'fix the name or add it to packageNames or notOnNpm in src/versions.test.ts',
        );
      }
      continue;
    }
    for (const target of targets) {
      const installed = versionAt(lock, target);
      if (installed !== version) {
        problems.push(
          `${file} names ${name} ${version}, but package-lock.json installs ${target} ${installed}`,
        );
      }
    }
  }
  return problems;
}

describe('versions in README.md', () => {
  const readme = read('README.md');

  it('finds the claims, the QR Code generator included', () => {
    const found = claims(readme);
    expect(found.length).toBeGreaterThan(30);
    expect(found.filter((c) => vendoredNames.has(c.name))).toHaveLength(2);
    expect(found.filter((c) => c.name === '@fontsource')).toHaveLength(1);
  });

  it('match package-lock.json', () => {
    expect(versionProblems('README.md', readme, lockPackages, true)).toEqual([]);
  });
});

describe('versions in the LICENSE files', () => {
  const files = globSync('src/**/LICENSE-*.txt', { cwd: root }).sort();

  it.each(files)('%s matches package-lock.json', (file) => {
    expect(versionProblems(file, read(file), lockPackages, false)).toEqual([]);
  });
});

describe('versionProblems', () => {
  /** The lock file with one package at another version. */
  const bumped = (target: string, version: string): LockPackages => ({
    ...lockPackages,
    [`node_modules/${target}`]: { ...lockPackages[`node_modules/${target}`], version },
  });

  it('finds a version in the middle of a LICENSE line', () => {
    const file = 'src/tools/pdf/sign/LICENSE-fonts.txt';
    expect(
      versionProblems(file, read(file), bumped('@fontsource/great-vibes', '99.0.0'), false),
    ).toEqual([
      `${file} names @fontsource/great-vibes 6.0.1, but package-lock.json installs @fontsource/great-vibes 99.0.0`,
    ]);
  });

  it('finds a dependency named after the package that uses it', () => {
    const file = 'src/tools/query/LICENSE-read-excel-file.txt';
    expect(versionProblems(file, read(file), bumped('worker-f', '99.0.0'), false)).toEqual([
      `${file} names worker-f 0.1.27, but package-lock.json installs worker-f 99.0.0`,
    ]);
  });

  it('checks each @fontsource font the README names', () => {
    const problems = versionProblems(
      'README.md',
      read('README.md'),
      bumped('@fontsource/great-vibes', '99.0.0'),
      true,
    );
    expect(problems).toEqual([
      'README.md names @fontsource 6.0.1, but package-lock.json installs @fontsource/great-vibes 99.0.0',
    ]);
  });

  it('checks the top-level copy, and a nested one only where a file says so', () => {
    expect(versionProblems('x.txt', 'tslib 1.14.1', lockPackages, false)).toEqual([
      'x.txt names tslib 1.14.1, but package-lock.json installs tslib 2.9.1',
    ]);
    const jspdf = 'src/tools/diagram/LICENSE-jspdf.txt';
    expect(versionProblems(jspdf, 'pako 2.2.0', lockPackages, false)).toEqual([]);
    expect(versionProblems('x.txt', 'pako 2.2.0', lockPackages, false)).toHaveLength(1);
  });

  it('checks libheif against libheif-js', () => {
    expect(
      versionProblems('x.txt', 'libheif v1.23.7', bumped('libheif-js', '1.24.0'), false),
    ).toEqual(['x.txt names libheif 1.23.7, but package-lock.json installs libheif-js 1.24.0']);
  });

  it('checks the QR Code generator against the vendored file', () => {
    const text = 'Project Nayuki QR Code generator 9.9.9';
    expect(versionProblems('README.md', text, lockPackages, true)).toEqual([
      `README.md names Project Nayuki QR Code generator 9.9.9, but src/vendor/ holds ${vendoredQr}`,
    ]);
  });

  it('refuses unknown names in the README only', () => {
    expect(versionProblems('README.md', 'version 1.2.3', lockPackages, true)).toHaveLength(1);
    expect(versionProblems('x.txt', 'version 1.2.3', lockPackages, false)).toEqual([]);
  });
});
