// The README and the LICENSE-*.txt files name exact versions of the libraries in the build.
// These tests compare each of those versions with the one package-lock.json installs, so a
// dependency update that leaves the text behind fails here.
import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

/** Every installed version of each package name, from package-lock.json. */
const installed = new Map<string, Set<string>>();
const lock = JSON.parse(read('package-lock.json')) as {
  packages: Record<string, { version?: string }>;
};
for (const [path, entry] of Object.entries(lock.packages)) {
  const at = path.lastIndexOf('node_modules/');
  if (at < 0 || !entry.version) continue;
  const name = path.slice(at + 'node_modules/'.length);
  installed.set(name, (installed.get(name) ?? new Set()).add(entry.version));
}

/** Names the README uses for npm packages, when they differ from the package name. */
const readmeNames: Record<string, string> = {
  'pdf.js': 'pdfjs-dist',
  WaveDrom: 'wavedrom',
  'viz.js': '@viz-js/viz',
  Mermaid: 'mermaid',
  DOMPurify: 'dompurify',
  jsPDF: 'jspdf',
  'DuckDB-Wasm': '@duckdb/duckdb-wasm',
  'brotli.js': 'brotli',
  jsdiff: 'diff',
  'Apache Arrow': 'apache-arrow',
  // "Dancing Script, Great Vibes and Caveat ([`@fontsource`](...) 6.0.1)"
  '@fontsource': '@fontsource/caveat',
  // "from `@tesseract.js-data/eng`, `fra` and `ara` 1.0.0"
  ara: '@tesseract.js-data/ara',
};

/**
 * Names in the README followed by a version that is not an npm package's: code compiled into
 * a package, whose version the package's own files state, and the vendored QR Code generator,
 * checked against its file below.
 */
const notOnNpm = new Set([
  'Graphviz',
  'Expat',
  'libheif',
  'libde265',
  'DuckDB',
  'generator',
  'version',
]);

/** `name 1.2.3` claims in Markdown: the name is a link text, inline code or a word. */
function readmeClaims(markdown: string): { name: string; version: string }[] {
  const prose = markdown.replace(/^```[\s\S]*?^```/gm, '');
  const claim =
    /(?:\[`?([^\]`]+)`?\]\([^)]*\)|`([^`]+)`|(Apache Arrow|[A-Za-z@][\w.@/-]*))\s+v?(\d+\.\d+\.\d+)(?![\w.])/g;
  return [...prose.matchAll(claim)].map((m) => ({
    name: m[1] ?? m[2] ?? m[3] ?? '',
    version: m[4] ?? '',
  }));
}

function versionProblem(file: string, name: string, version: string): string | undefined {
  const versions = installed.get(name);
  if (!versions) return `${file}: ${name} is not in package-lock.json`;
  if (versions.has(version)) return undefined;
  return `${file} names ${name} ${version}, but package-lock.json installs ${[...versions].join(', ')}`;
}

describe('versions in README.md', () => {
  const claims = readmeClaims(read('README.md'));

  it('finds the claims', () => {
    expect(claims.length).toBeGreaterThan(30);
  });

  it('match package-lock.json', () => {
    const problems: string[] = [];
    for (const { name, version } of claims) {
      if (notOnNpm.has(name)) continue;
      const pkg = readmeNames[name] ?? name;
      if (!installed.has(pkg) && !(name in readmeNames)) {
        problems.push(
          `README.md names "${name}" ${version}: add it to readmeNames or notOnNpm in src/versions.test.ts`,
        );
        continue;
      }
      const problem = versionProblem('README.md', pkg, version);
      if (problem) problems.push(problem);
    }
    expect(problems).toEqual([]);
  });

  it('match the vendored QR Code generator', () => {
    const header = read('src/vendor/qrcodegen/qrcodegen.ts').slice(0, 600);
    const vendored = /at tag v(\d+\.\d+\.\d+)/.exec(header)?.[1];
    expect(vendored).toBeDefined();
    const named = claims.filter((c) => c.name === 'generator' || c.name === 'version');
    expect(named.length).toBeGreaterThan(0);
    for (const c of named) expect(c.version, `README.md: ${c.name} ${c.version}`).toBe(vendored);
  });
});

// A line of a LICENSE file that starts with an npm package name and a version, as in
// "mermaid 12.4.1 (MIT)", "fflate 0.8.4, used by ..." or "- @jsquash/png 3.1.1: ...". Names
// that are not in package-lock.json (Graphviz, libpng and so on) are left alone.
const licenseLine = /^(?:- )?(@?[a-z0-9][\w.-]*(?:\/[\w.-]+)?) v?(\d+\.\d+\.\d+)(?![\w.])/gm;

describe('versions in the LICENSE files', () => {
  const files = globSync('src/**/LICENSE-*.txt', { cwd: root }).sort();

  it.each(files)('%s matches package-lock.json', (file) => {
    const problems: string[] = [];
    for (const m of read(file).matchAll(licenseLine)) {
      const [, name = '', version = ''] = m;
      if (!installed.has(name)) continue;
      const problem = versionProblem(file, name, version);
      if (problem) problems.push(problem);
    }
    expect(problems).toEqual([]);
  });
});
