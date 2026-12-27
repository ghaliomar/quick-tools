# quick-tools

Browser tools published at <https://ghaliomar.com/quick-tools/>. The site is a
Vite multi-page build with strict TypeScript, Preact, Vitest and Playwright,
deployed to GitHub Pages by GitHub Actions. Issue #20 tracks the move of every
tool to this setup; until a tool is ported, its page is a static file in
`public/`.

## Conventions

- Each tool lives in its own folder and registers itself with `meta.ts`. There
  is no shared list to edit.
- URLs, `#hash` share links and `localStorage` keys (`quick-tools:<tool>`) stay
  compatible.
- Everything runs in the browser. A tool that sends data anywhere says so on
  the page.
- Logic goes in plain TypeScript modules with unit tests; UI goes in Preact
  components.
- Text on pages and in the README is short, plain and factual, with no
  marketing language, and is run through the humanizer skill.
- Issues, pull requests and commit messages are public. They are declarative
  and only track work.

## Commands

Node 26 (`.nvmrc`). Install with `npm ci`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server at <http://localhost:5173/quick-tools/> |
| `npm run build` | `npm run typecheck`, then `vite build` into `dist/` |
| `npm run typecheck` | `tsc` with `tsconfig.json` (browser code in `src/`) and `tsconfig.node.json` (configs, `tests/` and the unit tests in `src/`) |
| `npm run preview` | Serves `dist/` at <http://localhost:4173/quick-tools/> |
| `npm test` | `test:unit`, then `test:e2e` |
| `npm run test:unit` | Vitest, once |
| `npm run test:e2e` | Builds, then runs Playwright against `vite preview` |
| `npm run lint` | ESLint, then `prettier --check` |
| `npm run format` | `prettier --write` |

Playwright needs Chromium: `npx playwright install chromium`.

## Layout

- `pages/`: HTML shells for the pages Vite builds. The folder mirrors the
  site: `pages/table.html` is served at `table.html`, `pages/qr/index.html` at
  `qr/`, and later `pages/index.html` at the root. It is the Vite `root`, and
  the build takes every `.html` file under `pages/` as an entry, at any
  depth, so there is no list of pages to edit. The folder does not exist until the
  first port.
- `public/`: pages that are not ported yet, with their vendored libraries.
  Vite copies this folder to `dist/` byte for byte, so each file keeps its URL
  (`public/qr/index.html` is served at `/quick-tools/qr/`). These pages are
  plain HTML with inline scripts and are not linted, formatted or type-checked.
  Change them only to fix a bug before their port.
- `src/tools/<id>/`: everything else that belongs to a tool. `meta.ts` holds
  its metadata, typed as `ToolMeta` from `src/tools/types.ts`; the folder name
  is the tool's id.
- `src/tools/registry.ts`: collects every `meta.ts` with `import.meta.glob`
  and exports `tools`, sorted by name.
- `tests/`: Playwright page tests.
- `vite.config.ts`: `root` is `pages/`, `publicDir` is `public/`, `outDir` is
  `dist/`, and `base` is `/quick-tools/`. The config throws if a page exists in
  both `pages/` and `public/`. While `pages/` has no HTML file, a placeholder
  entry satisfies Rolldown and its output is dropped. `/src/` in a page shell
  is an alias for the repository's `src/`. A small plugin makes the dev and
  preview servers serve `folder/index.html` at `folder/` and redirect `folder`
  to `folder/`, as GitHub Pages does, for folders in `pages/` and `public/`.
- `.github/workflows/deploy.yml`: lint, build, unit tests and page tests on
  pull requests and on `main`; upload and deploy to Pages on `main` only.

## Adding or porting a tool

1. Create `src/tools/<id>/meta.ts` with a default export that `satisfies
   ToolMeta`. List every host the page contacts in `network` and the file types
   it opens in `fileTypes`.
2. Put logic in plain TypeScript modules with `*.test.ts` files next to them,
   and UI in Preact components (`.tsx`), all under `src/tools/<id>/`.
3. Add the HTML shell at the page's URL under `pages/`, for example
   `pages/qr/index.html` for `qr/`. It loads the tool with
   `<script type="module" src="/src/tools/<id>/main.tsx">`. The shell is the
   only file a tool keeps outside `src/tools/<id>/`. Existing URLs
   (`latex.html`, `table.html`, `qr/`, `barcode/`, `diff/`, `pdf/`) must not
   change.
4. Remove the tool's old files from `public/` in the same change. The build
   fails while a page is in both folders.
5. Until the index page is generated from the registry, keep the tool's card
   in `public/index.html` in step with `meta.ts`. The smoke test checks that
   the index links to every registered tool.

Pages are served under `/quick-tools/`. Links and fetches in tool code use
relative paths or `import.meta.env.BASE_URL`, never root paths such as `/qr/`.

## Tests

- Unit tests are `src/**/*.test.ts(x)`, run by Vitest from the repository
  root.
- Unit tests run in Node. A test that needs a DOM starts with
  `// @vitest-environment happy-dom`.
- Page tests are `tests/*.spec.ts`, run by Playwright in Chromium against
  `dist/` served by `vite preview` on port 4173. Build first; `npm run
  test:e2e` does.
- `tests/smoke.spec.ts` opens the index and every registered tool's page. It
  fails on console errors, uncaught exceptions, failed requests, HTTP errors
  and a title that differs from the tool's name. It blocks requests to other
  hosts, so it does not depend on outside services, and fails when a page
  contacts a host missing from its tool's `network`. A separate test opens
  `latex.html#tex=x` and expects exactly the hosts in LaTeX's `network`.
- Playwright cannot run `import.meta.glob`, so the smoke test loads the
  registry through Vite's `runnerImport`.
- CI runs `npm run lint`, `npm run build`, `npm run test:unit` and
  `npx playwright test`, in that order.

## Golden files

`tests/golden/` records what the pages in `public/` produced before they were
ported, so each port can be checked against them. Each tool has its inputs in
`tests/golden/<tool>.ts`, a Playwright spec in `tests/golden/<tool>.spec.ts`
and the recorded files in `tests/golden/<tool>/`:

- QR: payload, info line, messages and module matrix for each input at levels
  L, M, Q and H.
- Barcode: modules and value from the encoder, the page's messages, and the
  downloaded SVG.
- Table: each output format as Copy puts it on the clipboard, for pasted text,
  spreadsheet and web page HTML, CSV, Markdown and LaTeX.
- Diff: summary, side-by-side and unified rows, and the downloaded `.patch`.
- PDF: what Arrange pages and Fill & sign save, as `describePdf` reads it: for
  each page the text drawn (Form XObjects included), size, rotation and image
  boxes, and for each form field its value and each widget's `/AS` and
  appearance text. The input files are in `tests/golden/pdf/fixtures/`,
  written by `tests/golden/pdf-fixtures.ts`.

While a legacy page exists, its spec runs with the other page tests and fails
when the page's output no longer matches the files. `npm run test:golden` runs
only these specs. `npm run golden` records the fixtures and the golden files
again, deletes files that are no longer produced, and writes nothing if a test
fails. Run it only when a change to a legacy page is meant to change its
output.

Once a tool is ported and its page leaves `public/`, its spec is skipped and
its golden files are frozen. The port compares against them in its own tests
and never records them again.

Some recorded text belongs to the old interface (info lines, notes, messages,
file names) and will change. Each tool module has a helper that picks what a
port must reproduce:

- `qrFacts`: the payload, and for each level the version, the level used and
  the matrix.
- `barcodeFacts`: the encoding (for rejected input, only that it is rejected
  and the suggested fix) and the SVG drawing from `barcodeSvgGeometry`.
- `tableFacts`: the header and LaTeX settings taken from the input. The
  output files are compared exactly.
- `diffFacts`: the patch text and both views as rows (`kind`, line numbers,
  text and highlighted pieces), without CSS classes.
- `pdfFacts`: `describePdf` of each saved PDF.

A port builds the same shape from its own output and compares it with the
helper's result for the golden file, read with `readGoldenJson` or
`readGolden` from `tests/golden/files.ts`. Unit tests in `src/` can import
these modules, as `src/golden.test.ts` does. `tsconfig.node.json` type-checks
unit tests, so Node APIs are available there.

After a merge, the legacy PDF page keeps form widgets on the pages but drops
the AcroForm (pdf-lib `copyPages` does not copy it), so `pdf/merge-form.json`
records fields that can no longer be filled. Ports need not reproduce this.

Prettier skips the folders of recorded files, and
`tests/golden/.gitattributes` keeps their line endings as they are.

## Shared helpers

Code that more than one tool needs lives in `src/shared/`, with tests next to
each module. Use these instead of writing new copies.

- `storage.ts`: saved state in `localStorage` under `storageKey(tool)`
  (`quick-tools:<tool>`, or `quick-tools:<tool>:<part>`). `loadState` takes a
  fallback and a parser that checks the stored value. `saveState`, `saveText`
  and `removeState` return false when storage is blocked or full, and
  `saveFirstFitting` saves the first of several smaller versions that fits.
  With `removeOnFailure`, `saveText` removes the key when the text does not
  fit, which the Barcode label list needs.
- `hash.ts`: share state in the URL hash (`#key=value&...`). `writeHash`
  replaces the current history entry unless `push` is set. The QR Code and
  LaTeX ports must pass `{ rest: 'text' }` and `{ rest: 'tex' }` to `readHash`
  and the other hash functions. The old pages read everything after `#text=`
  or `#tex=` as the value, `&` included, and links typed by hand depend on
  that.
- `download.ts`: `downloadBlob`, `downloadBytes`, `downloadText` and
  `downloadUrl` save a file through a temporary link.
- `clipboard.ts`: `copyText`, with a fallback for older browsers, and
  `copyPng`. Both report whether the copy worked; the page shows any message.
- `files.ts`: `readBytes`, `readText` and `decodeText` (UTF-8, or UTF-16 with
  a byte order mark), and type checks such as `looksLikePdf`, `isPng`,
  `isJpeg`, `isPdfFile` and `isHeicFile`.
- `color.ts`: `validHex`, `hexToRgb`, `luminance` and `contrastRatio` for
  `#rrggbb` colors.
- `export/`: writes a `Drawing` (filled rectangles and text in drawing units)
  as SVG (`svgMarkup`), PDF (`drawingPdf`, or `pdfDocument` for several
  pages), EPS (`drawingEps`) or PNG (`drawingPng`, with `setPngDpi` for the
  print resolution). `crc32` is here too. The options that reproduce the QR
  Code and Barcode pages' files are in `tests/shared-exports.spec.ts`.

Nothing in `src/shared/` shows UI. Messages such as toasts belong to the UI
components in `src/ui/`.

`tests/shared-exports.spec.ts` checks the exporters against the legacy QR Code
and Barcode pages. `npm run fixtures:shared` saves those pages' files to
`tests/fixtures/shared/exports.json`, merging by case name, and writes nothing
when a test fails. The unit tests compare against that file once the pages are
ported.

## Dependencies

- Versions are pinned exactly (`npm install --save-exact`), and
  `package-lock.json` is committed.
- TypeScript stays on 6.0 because typescript-eslint 8 supports `typescript`
  below 6.1 only.
- Prettier skips Markdown, `public/` and `dist/`. ESLint and Prettier also
  skip `.claude/`.

## License

The repository is AGPL-3.0 (`LICENSE`). Vendored and npm code keeps its own
license; the README's license section lists the vendored files.
