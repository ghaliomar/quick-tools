import { createReadStream, existsSync, globSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, resolve, sep } from 'node:path';
import preact from '@preact/preset-vite';
import { defineConfig, runnerImport, type Connect, type Plugin } from 'vite';
import { fillApp } from './src/index/shell';
import { addFavicon } from './src/tools/favicon';
import { langPath, langSource, languages } from './src/tools/ocr/langs';
import type { Tool } from './src/tools/types';

const base = '/quick-tools/';
const pagesDir = resolve(import.meta.dirname, 'pages');
const publicDir = resolve(import.meta.dirname, 'public');
const outDir = resolve(import.meta.dirname, 'dist');

// HTML pages that Vite builds. pages/ mirrors the site: pages/table.html is
// served at table.html and pages/qr/index.html at qr/. Files in public/ are
// copied to dist/ unchanged.
const pages = globSync('**/*.html', { cwd: pagesDir }).sort();

// A page in both folders would make the build overwrite one with the other.
const clashes = pages.filter((page) => existsSync(resolve(publicDir, page)));
if (clashes.length > 0) {
  throw new Error(`These pages exist in both pages/ and public/: ${clashes.join(', ')}`);
}

// Rolldown needs at least one entry. While no page is built by Vite, the build
// uses an empty placeholder entry and drops its output.
function placeholderEntry(): Plugin {
  const id = '\0placeholder-entry';
  return {
    name: 'quick-tools:placeholder-entry',
    apply: 'build',
    config: () => ({ build: { rolldownOptions: { input: { placeholder: id } } } }),
    resolveId: (source) => (source === id ? id : null),
    load: (source) => (source === id ? 'export {};' : null),
    generateBundle(_options, bundle) {
      for (const [file, output] of Object.entries(bundle)) {
        // Removing an output file from the bundle is how a plugin drops it.
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
        if (output.type === 'chunk' && output.facadeModuleId === id) delete bundle[file];
      }
    },
  };
}

// The index page is rendered to HTML at build time, so its tool list is in
// the page before any script runs; src/index/main.tsx then hydrates it.
function prerenderIndex(): Plugin {
  return {
    name: 'quick-tools:prerender-index',
    apply: 'build',
    transformIndexHtml: {
      order: 'pre',
      async handler(html, ctx) {
        if (ctx.path !== '/index.html') return html;
        const { module } = await runnerImport<{ html: string }>('/src/index/prerender.tsx', {
          root: import.meta.dirname,
          configFile: false,
          logLevel: 'silent',
          plugins: [preact()],
        });
        return fillApp(html, module.html);
      },
    },
  };
}

// Each page gets a generated icon: a tool page its tool's icon from meta.ts,
// found through the /src/tools/<id>/ path of its script, and the other pages
// the icons in pageIcons (src/tools/favicon.ts). A page with neither fails.
// The registry uses import.meta.glob, so it is loaded through Vite, once.
function favicons(): Plugin {
  let registry: Promise<readonly Tool[]> | undefined;
  const loadTools = () =>
    (registry ??= runnerImport<{ tools: readonly Tool[] }>('/src/tools/registry.ts', {
      root: import.meta.dirname,
      configFile: false,
      logLevel: 'silent',
    }).then(({ module }) => module.tools));
  return {
    name: 'quick-tools:favicons',
    transformIndexHtml: {
      order: 'pre',
      async handler(html, ctx) {
        return addFavicon(html, `pages${ctx.path}`, await loadTools());
      },
    },
  };
}

// GitHub Pages serves a folder's index.html at "folder/" and redirects
// "folder" to "folder/". The dev server only serves public/ by exact path and
// the preview server does not redirect, so both get the same behavior here.
function folderIndexes(): Plugin {
  const handler =
    (roots: string[]): Connect.NextHandleFunction =>
    (req, res, next) => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (!url.pathname.startsWith(base)) return next();
      const rel = decodeURIComponent(url.pathname.slice(base.length));
      const found = roots.some((root) => {
        const dir = resolve(root, rel);
        const inside = dir === root || dir.startsWith(root + sep);
        return inside && existsSync(resolve(dir, 'index.html')) && statSync(dir).isDirectory();
      });
      if (!found) return next();
      if (!url.pathname.endsWith('/')) {
        res.statusCode = 301;
        res.setHeader('Location', `${url.pathname}/${url.search}`);
        res.end();
        return;
      }
      req.url = `${url.pathname}index.html${url.search}`;
      next();
    };
  return {
    name: 'quick-tools:folder-indexes',
    configureServer(server) {
      server.middlewares.use(handler([pagesDir, publicDir]));
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler([outDir]));
    },
  };
}

// Files from npm packages served at fixed paths on the site, such as the OCR language data
// (ocr/lang/eng.traineddata.gz), which Tesseract fetches by name. The build copies them into
// dist/. The dev and preview servers serve them from node_modules/ as GitHub Pages serves a
// .gz file: as is, as application/gzip, with no Content-Encoding (vite preview would
// otherwise send it with Content-Encoding: gzip, and the browser would unpack it).
function npmFiles(files: { from: string; to: string }[]): Plugin {
  const require = createRequire(import.meta.url);
  const found = files.map((f) => ({ path: require.resolve(f.from), to: f.to }));
  const serve: Connect.NextHandleFunction = (req, res, next) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    const file = found.find((f) => path === base + f.to);
    if (!file) return next();
    res.setHeader(
      'Content-Type',
      file.to.endsWith('.gz') ? 'application/gzip' : 'application/octet-stream',
    );
    res.setHeader('Content-Length', String(statSync(file.path).size));
    createReadStream(file.path).pipe(res);
  };
  return {
    name: 'quick-tools:npm-files',
    configureServer(server) {
      server.middlewares.use(serve);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serve);
    },
    generateBundle() {
      for (const f of found)
        this.emitFile({ type: 'asset', fileName: f.to, source: readFileSync(f.path) });
    },
  };
}

// Some libraries fall back to a CDN when a path is not set, as tesseract.js does for its
// worker, core and language data. The site sets every path, so the build replaces those CDN
// addresses with a scheme no browser loads: a path left unset then fails at once instead of
// reaching another host. tests/ocr.spec.ts checks that dist/ names no CDN.
const cdnPattern = /https:\/\/(cdn\.jsdelivr\.net|unpkg\.com)\//g;
const noCdn = (code: string) => code.replace(cdnPattern, 'blocked-cdn:/');
const hasCdn = (code: string) => /https:\/\/(cdn\.jsdelivr\.net|unpkg\.com)\//.test(code);

function blockCdns(): Plugin {
  return {
    name: 'quick-tools:block-cdns',
    apply: 'build',
    enforce: 'pre',
    // Script files imported with ?url (such as tesseract.js's worker) are emitted here, after
    // the rewrite, so their hashed names match what they hold.
    load(id) {
      const [file, query] = id.split('?');
      if (query !== 'url' || !file || !/\.m?js$/.test(file)) return null;
      const code = readFileSync(file, 'utf8');
      if (!hasCdn(code)) return null;
      const ref = this.emitFile({
        type: 'asset',
        name: basename(file),
        source: noCdn(code),
      });
      return `export default import.meta.ROLLUP_FILE_URL_${ref};`;
    },
    renderChunk(code) {
      return hasCdn(code) ? noCdn(code) : null;
    },
  };
}

export default defineConfig({
  root: pagesDir,
  publicDir,
  base,
  appType: 'mpa',
  resolve: {
    alias: [
      // Page shells load their code as /src/..., which points at src/ in the repository.
      { find: /^\/src\//, replacement: `${resolve(import.meta.dirname, 'src')}/` },
      // MathJax's SVG output imports its default font through this name. The
      // LaTeX page uses the MathJax TeX font; without the alias the build would
      // also bundle the larger New Computer Modern font, which is never used.
      { find: /^#default-font\//, replacement: '@mathjax/mathjax-tex-font/mjs/' },
      // jsPDF's html() and addSvgAsImage() load html2canvas and canvg, which
      // no page uses. Pointing both at a stub keeps them out of the build.
      {
        find: /^(html2canvas|canvg)$/,
        replacement: resolve(import.meta.dirname, 'src/tools/diagram/jspdf-unused.ts'),
      },
    ],
  },
  plugins: [
    preact(),
    prerenderIndex(),
    favicons(),
    folderIndexes(),
    npmFiles(languages.map((l) => ({ from: langSource(l.code), to: langPath(l.code) }))),
    blockCdns(),
    ...(pages.length > 0 ? [] : [placeholderEntry()]),
  ],
  build: {
    outDir,
    emptyOutDir: true,
    ...(pages.length > 0 && {
      rolldownOptions: { input: pages.map((page) => resolve(pagesDir, page)) },
    }),
  },
  preview: { port: 4173, strictPort: true },
});
