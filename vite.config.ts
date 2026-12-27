import { existsSync, globSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import preact from '@preact/preset-vite';
import { defineConfig, type Connect, type Plugin } from 'vite';

const base = '/quick-tools/';
const pagesDir = resolve(import.meta.dirname, 'pages');
const publicDir = resolve(import.meta.dirname, 'public');
const outDir = resolve(import.meta.dirname, 'dist');

// HTML pages that Vite builds. pages/ mirrors the site: pages/table.html is
// served at table.html and pages/qr/index.html at qr/. Pages not yet ported are
// static files in public/, which Vite copies to dist/ unchanged.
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
    ],
  },
  plugins: [preact(), folderIndexes(), ...(pages.length > 0 ? [] : [placeholderEntry()])],
  build: {
    outDir,
    emptyOutDir: true,
    ...(pages.length > 0 && {
      rolldownOptions: { input: pages.map((page) => resolve(pagesDir, page)) },
    }),
  },
  preview: { port: 4173, strictPort: true },
});
