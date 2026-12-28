# quick-tools

Browser tools published at <https://ghaliomar.com/quick-tools/>. The site is a
Vite multi-page build with strict TypeScript, Preact, Vitest and Playwright,
deployed to GitHub Pages by GitHub Actions. Every page is built from `pages/`
and `src/`; there is no folder of static files.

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
  `qr/`, and `pages/index.html` at the root. It is the Vite `root`, and
  the build takes every `.html` file under `pages/` as an entry, at any
  depth, so there is no list of pages to edit. `pages/ui/index.html` is the
  UI components demo page.
- `src/tools/<id>/`: everything else that belongs to a tool. `meta.ts` holds
  its metadata, typed as `ToolMeta` from `src/tools/types.ts`; the folder name
  is the tool's id.
- `src/vendor/`: third-party source that is not on npm, copied from upstream
  with as few changes as possible, each listed in a comment at the top of the
  file. ESLint and Prettier skip it. Only `qrcodegen/` is left: Project
  Nayuki's QR Code generator 1.8.0, which stays vendored because the author
  publishes no npm package for the TypeScript version (the npm packages that
  carry it are repackagings by others).
- `src/ui/`: design tokens, base styles and shared Preact components. See
  "UI components and tokens" below.
- `src/tools/registry.ts`: collects every `meta.ts` with `import.meta.glob`
  and exports `tools`, sorted by name, and `groups`, the index groups in page
  order with their tools by `order`.
- `src/index/`: the index page (`pages/index.html`). It is not a tool, so it
  lives outside `src/tools/`, where every folder is a tool id with a
  `meta.ts`. `filter.ts` holds the filter rules and `keys.ts` the `/`
  shortcut check, both with unit tests. The build renders the page to HTML
  with `prerender.tsx` and puts it in `#app` (`fillApp` in `shell.ts`), so
  the tool list works without JavaScript; `main.tsx` hydrates it. A
  `<noscript>` style in `pages/index.html` hides the filter when JavaScript is
  off. Text typed into the box before hydration is kept. Once hydrated, the
  page's outer element gets `data-ready`. A row
  shows "needs internet" when the tool's `network` lists a host, and the
  filter matches "internet" for those tools and "offline" for the others.
- `tests/`: Playwright page tests.
- `vite.config.ts`: `root` is `pages/`, `outDir` is `dist/`, `base` is
  `/quick-tools/`, and `publicDir` is off, since every file comes from
  `pages/`, `src/` or npm. `/src/` in a page shell
  is an alias for the repository's `src/`. `#default-font/` points MathJax's
  default font at the MathJax TeX font, so the build does not bundle the New
  Computer Modern font as well. `html2canvas` and `canvg`, which jsPDF loads
  only for methods no page uses, resolve to a stub
  (`src/tools/diagram/jspdf-unused.ts`), so the build does not ship them. A
  small plugin makes the dev and preview servers serve `folder/index.html` at
  `folder/` and redirect `folder` to `folder/`, as GitHub Pages does, for
  folders in `pages/` (dev) and `dist/` (preview). Another, used only in the
  build, renders the index into its shell. `favicons` adds each page's
  `<link rel="icon">`, in the dev server and the build, with `addFavicon`
  from `src/tools/favicon.ts` (see "Page icons" below). It loads the
  registry once and loads it again after a `meta.ts` under `src/tools/`
  changes in the dev server, and at the start of each build in watch mode.
  `npmFiles` serves files from npm packages at fixed paths: the build copies
  them into `dist/`, and the dev and preview servers serve them from
  `node_modules/`, a `.gz` file as `application/gzip` with no
  `Content-Encoding`, as GitHub Pages does. OCR
  uses it for its language data (`ocr/lang/<code>.traineddata.gz`, listed in
  `src/tools/ocr/langs.ts`), which Tesseract fetches by name. `blockCdns`
  replaces jsDelivr and unpkg addresses in the built JavaScript with a scheme
  no browser loads (tesseract.js falls back to jsDelivr for unset paths);
  `tests/ocr.spec.ts` fails if `dist/` names either. A script file imported
  with `?url` that names a CDN is emitted by this plugin after the rewrite,
  so its hashed name matches its contents; other `?url` files take Vite's
  usual path.
- `.github/workflows/deploy.yml`: lint, build, unit tests and page tests on
  pull requests and on `main`; upload and deploy to Pages on `main` only.

## Adding a tool

1. Create `src/tools/<id>/meta.ts` with a default export that `satisfies
   ToolMeta`. List every host the page contacts in `network` and the file types
   it opens in `fileTypes`. The index uses the rest:
   - `group`: one of the ids in `toolGroups` in `src/tools/types.ts`
     (`documents`, `images-codes`, `text-data`). Add a group there, with its
     heading, when no existing one fits.
   - `order`: position within the group, unique within it.
   - `icon`: SVG path data for a 24 by 24 grid, drawn as a 1.6 px stroke in
     the accent color with round caps and joins and no fill. Only path data
     fits here, so circles and rectangles are written as path commands. The
     same path is the page's favicon, unless `favicon` gives a simpler
     drawing for 16 px.
   - `formats`: two or three file types the tool opens or saves, as short
     lowercase names such as `svg` or `csv`, shown on the right of the row.
   - `description`: one or two plain sentences. The README tool table repeats
     it word for word.
2. Put logic in plain TypeScript modules with `*.test.ts` files next to them,
   and UI in Preact components (`.tsx`), all under `src/tools/<id>/`.
3. Add the HTML shell at the page's URL under `pages/`, for example
   `pages/qr/index.html` for `qr/`. It loads the tool with
   `<script type="module" src="/src/tools/<id>/main.tsx">`; that path also
   tells the build which tool's icon the page gets. The shell has no
   `<link rel="icon">` of its own. The shell is the only file a tool keeps
   outside `src/tools/<id>/`. Existing URLs (`latex.html`, `table.html`,
   `graphpaper.html`, `qr/`, `barcode/`, `diff/`, `pdf/`, `pdf/sign/`,
   `ocr/`, `image/`, `diagram/`, `query/`) must not change.
4. Add a row for the tool to the README tool table, with the name, the live
   URL (`https://ghaliomar.com/quick-tools/<path>`) and the description from
   `meta.ts`, in the order the index lists the tools. The Network column says
   "Works fully offline" when `network` is empty and starts with "Needs
   internet" otherwise. `src/tools/readme.test.ts` fails when the table and
   the registry differ. The index needs no change: it lists every tool in the registry.

Pages are served under `/quick-tools/`. Links and fetches in tool code use
relative paths or `import.meta.env.BASE_URL`, never root paths such as `/qr/`.

## Page icons

The build gives every page one favicon, a `data:` SVG made by
`src/tools/favicon.ts`: the icon's path stroked in the light `--on-accent`
color, 2.2 units wide, over a rounded square in the light `--accent` color,
28 units wide around the 24 unit grid. Under `prefers-color-scheme: dark` the
square takes the dark `--accent` and the stroke the dark `--on-accent`. White
on the dark accent is about 2.1:1, so the stroke changes with it; the unit
test checks both pairs reach 4.5:1.

A page whose module script is under `/src/tools/<id>/` gets that tool's
`favicon`, or its `icon` when it has none, from the registry (Fill & sign, in
`src/tools/pdf/sign/`, gets the PDF Toolkit's). `favicon` is for icons whose
detail merges at 16 px; OCR, the Image Toolkit and the Data Query have one.
Other pages need an entry in `pageIcons`, keyed by their script's folder: the
index (`/src/index/`) and the UI demo (`/src/ui/demo/`). A page without a
module script, such as a static `404.html`, gets no icon that way: give it a
small module script and a `pageIcons` entry for that script's folder. The
build fails for a page with no tool and no entry, a page with no module
script or more than one, and a shell with a hand-written favicon link: any
`<link>` whose `rel` tokens include `icon` (`icon`, `shortcut icon`), in any
quoting. Links with `apple-touch-icon` or `mask-icon` are allowed; the build
does not add those. `favicon.test.ts` checks every shell in `pages/` and that
each tool's page loads its code from `src/tools/<id>/`; the smoke test checks
that every built page has exactly one icon link, in the accent color.

## UI components and tokens

`src/ui/` holds the shared look: color and font tokens, base styles and Preact
components. The demo page at `ui/` (`pages/ui/index.html`, code in
`src/ui/demo/`) shows every component in each of its states. It is not a tool
and is not in the registry.

- Import from `src/ui/index.ts`, for example `import { PageShell, ToolColumns }
  from '../../ui'`. That module also imports `ui.css` with the tokens and base
  styles, so a page needs no other stylesheet.
- Wrap the page in `PageShell` with the tool's name and a one-line
  description. Put the settings form and the output in `ToolColumns`. With
  `outputFirst` the output comes first in the page and on screen (on the
  left, or above the settings on narrow screens), for pages whose output is
  the thing being worked on, such as a PDF.
- Components: `TextField`, `TextAreaField`, `SelectField`, `NumberField`,
  `ColorField`, `CheckboxField`, `Button` (`primary`, `secondary` or `text`),
  `TabRow` with `TabPanel`, `PreviewPanel`, `FileDrop`, and `Toast` with
  `useToast`.
- Fields are controlled: pass `value` and a callback. Every field takes
  `label`, `hint`, `error`, `warning`, `disabled`, `name` and `id`, and sets up
  its own label, hint and ids. `error` shows a message under the control, sets
  `aria-invalid` and gives the control a `--danger` border. `warning` is for a
  value that is allowed but may cause trouble, such as low contrast or a narrow
  margin: the message shows under the control with a small icon, linked through
  `aria-describedby`, without `aria-invalid` or the danger border. Both lines are
  live regions; `TextAreaField` and `FieldFrame` take `announce={false}` to keep
  them linked but not live, for pages that announce a summary of their own.
  `TextField` and
  `TextAreaField` pass through common input attributes and events and take
  `inputRef`. `NumberField` with `nullable` allows an empty field, reported
  as null, for settings such as "auto". Constraints on a value belong in
  `min`, `max` and `step`. When a parent adjusts a reported value (rounding
  it, for example), the field shows the adjusted value when it loses focus or
  on Enter; until then the typed text stays.
- In `FileDrop` and in a tool's `fileTypes`, list extensions as well as MIME
  types. Browsers report no type for `.yaml` and video/mp2t for `.ts`.
- Colors are CSS custom properties named after the tokens (`--bg`, `--fg`,
  `--muted`, `--rule`, `--accent`, `--accent-soft`, `--panel`, `--on-accent`,
  `--control-border`, `--danger`), with dark values under
  `prefers-color-scheme: dark`. The paper set (`--paper`, `--paper-fg`,
  `--paper-muted`, `--paper-accent`, `--paper-accent-soft`, `--paper-rule`,
  `--paper-border`, `--paper-danger`) has the same values in both schemes,
  for what sits on a white page, such as a rendered PDF page or a signature
  pad; give such elements `color-scheme: light` too, so form controls on
  them keep their light look. `--rule` is for hairlines and secondary
  button borders. `--control-border` is for the borders of inputs, selects,
  text areas and color swatches, which need 3:1 against the page (WCAG
  1.4.11). `--danger` is for error messages and invalid controls. Fonts are
  `--font-serif`, `--font-sans` and `--font-mono`. Tool CSS uses only these
  colors. Canvas code reads a token's current value with `readToken`.
- A unit test checks that `tokens.ts` matches `tokens.css`, that every pair
  in `textPairs` reaches 4.5:1 and that every pair in `controlPairs` reaches
  3:1, in both schemes. Add a pair there before using a new combination.
- Controls are at least 44 px tall. Font sizes are in rem, so the browser's
  font size setting applies. Content is separated by hairline `--rule` lines;
  pages have no boxes, shadows or gradients. Small text uses `--muted` or
  `--fg`.

## Tests

- Unit tests are `src/**/*.test.ts(x)`, run by Vitest from the repository
  root. They run in Node; a test that needs a DOM starts with
  `// @vitest-environment happy-dom`, and component tests use
  `@testing-library/preact`. DOMPurify does not sanitize under happy-dom, so the
  Diagram Scratchpad's sanitizer tests use `// @vitest-environment jsdom`.
- Page tests are `tests/*.spec.ts`, run by Playwright in Chromium against
  `dist/` served by `vite preview`. Build first; `npm run test:e2e` does.
- Playwright serves `dist/` on port 4173, or on the port in
  `QT_PREVIEW_PORT`. It starts its own server and fails when the port is
  taken, so that a run never tests another clone's build by mistake.
  `QT_REUSE_SERVER=1` lets it use a server that is already running. Parallel
  runs in different clones each need their own port. The host is fixed to
  `127.0.0.1`.
- Vite allows one preview server per project directory, so stop `npm run
  preview` in the same clone before running Playwright. An error about a busy
  port that mentions `reuseExistingServer` means a server is already running
  there: stop it, or set `QT_REUSE_SERVER=1` to test it.
- `tests/smoke.spec.ts` opens the index and every registered tool's page. It
  fails on console errors, uncaught exceptions, failed requests, HTTP errors
  and a title that differs from the tool's name. It blocks requests to other
  hosts, so it does not depend on outside services, and fails when a page
  contacts a host missing from its tool's `network`. A separate test opens
  `latex.html#tex=x`, waits for the equation to render and expects no request
  to another host. Another opens every page under `pages/` and checks that it
  has exactly one icon link and that the icon uses the light `--accent`
  color.
- `tests/index.spec.ts` checks that the index lists the registry's tools in
  their groups, in the built HTML and with JavaScript off too, that hydration
  keeps the rendered rows and the typed text and the page does not shift
  while it loads, the filter (`/`, Enter, Escape, the no-match line,
  hidden groups, the live region), the "needs internet" note, the layout at
  390 px, focus rings and an axe check in light and dark mode. It waits for
  `data-ready` before using the filter.
- `tests/ui.spec.ts` opens the UI components demo page in light and dark
  mode. It runs an axe check, checks control heights, borders and focus
  rings, and fails on console errors.
- Playwright cannot run `import.meta.glob`, so the smoke test loads the
  registry through Vite's `runnerImport`.
- CI runs `npm run lint`, `npm run build`, `npm run test:unit` and
  `npx playwright test`, in that order.

## Golden files

`tests/golden/` holds what the legacy pages (the static pages in `public/`
before the move to this setup) produced, recorded before each tool was
rewritten. The legacy pages are gone, so the files are frozen: nothing records
them again, and each tool compares its own output with them in its own tests.
Each tool has its inputs and helpers in `tests/golden/<tool>.ts` and the
recorded files in `tests/golden/<tool>/`:

- QR: payload, info line, messages and module matrix for each input at levels
  L, M, Q and H.
- Barcode: modules and value from the encoder, the page's messages, and the
  downloaded SVG.
- Table: each output format as Copy puts it on the clipboard, for pasted text,
  spreadsheet and web page HTML, CSV, Markdown and LaTeX.
- Diff: summary, side-by-side and unified rows, and the downloaded `.patch`.
- PDF: what Arrange pages and Fill & sign save, as `describePdf` reads it.
  For each page: the text drawn (Form XObjects included), size, rotation,
  image boxes, and each Form XObject it draws (such as a flattened field) with
  its box, the strings and path-painting operators inside it, and a hash of
  its stream. For each form field: its value, and for each widget its `/AS`, a
  hash of each appearance state, and the text, path count and hash of the
  appearance in use. The input files are in `tests/golden/pdf/fixtures/`.
  `form-needappearances.pdf` has `/NeedAppearances true`, a text field with a
  value but no appearance, a text field whose appearance shows an older
  value, and two check boxes with only a `/Yes` appearance, one of them
  checked, as LaTeX hyperref writes them.

`tests/golden/table-corpus/` is a larger Table Converter corpus that
`npm run golden:table-corpus` (`tests/golden/table-corpus.ts`) can still write
again: it runs the old page's code from git at `LEGACY_COMMIT`.
`src/tools/table/corpus.test.ts` reads it. `tests/golden/harness.ts` has the
Playwright helpers that capture a page's downloads and clipboard writes, used
by `tests/table.spec.ts`.

The PDF records are frozen. `src/tools/pdf/golden.test.ts` (page model and
writer) and `tests/pdf.spec.ts` (through the page) compare the Arrange page
with them; `src/tools/pdf/sign/golden.test.ts` (form writer) and
`tests/pdf-sign.spec.ts` (through the page) compare Fill & sign. Fill & sign
draws looks for every field of `form-needappearances.pdf`, where the legacy
page left the fields it did not change as they were; `goldenOverrides` in
`tests/pdf-sign/golden.ts` changes the expected facts of
`needappearances-fill` to match, and `valuesFor` turns a case's inputs into
field values.

Some recorded text belongs to the old interface (info lines, notes, messages,
file names) and does not have to match. Each tool module has a helper that
picks what a tool must still reproduce:

- `qrFacts`: the payload, and for each level the version, the level used and
  the matrix.
- `barcodeFacts`: the encoding (for rejected input, only that it is rejected
  and the suggested fix) and the SVG drawing from `barcodeSvgGeometry`.
- `tableFacts`: the header and LaTeX settings taken from the input. The
  output files are compared exactly.
- `diffFacts`: the patch text and both views as rows (`kind`, line numbers,
  text and highlighted pieces), without CSS classes.
- `pdfFacts`: the facts of each saved PDF. Path counts and hashes depend on
  how the legacy page and pdf-lib draw, so they become `drawn` (a widget or
  flattened field draws text or paths) and `marked` (a check box or radio
  button shows a look other than its `/Off` one). Flattened check boxes and
  radio buttons also need `describePdf` of the fixture that was opened, and
  are found by their box: flattened boxes are compared exactly and matched to
  the opened PDF's widgets within 0.01. The PDF writer must therefore
  flatten each field into a Form XObject whose `/BBox` maps onto the widget's
  `/Rect`, as pdf-lib does. A field drawn straight into the page content leaves no `forms`
  entry and fails. A flattened box is `marked: true` when it draws one of the
  opened widget's non-Off looks or a new look with text (a check mark from a
  font), `false` when it draws the widget's `/Off` look, and `'unknown'` when
  it draws a new look without text, which could be an empty box or a check
  mark made of paths. A writer that flattens with new path drawings must check
  those boxes another way: reuse the opened PDF's looks, or render the page.
  The records already hold `'unknown'` for the new `/Off` looks that the
  legacy page's `markAppearance` draws.

A tool's test builds the same shape from its own output and compares it with the
helper's result for the golden file, read with `readGoldenJson` or
`readGolden` from `tests/golden/files.ts`. Unit tests in `src/` can import
these modules, as `src/golden.test.ts` does. `tsconfig.node.json` type-checks
unit tests, so Node APIs are available there.

After a merge, the legacy PDF page keeps form widgets on the pages but drops
the AcroForm (pdf-lib `copyPages` does not copy it), so `pdf/merge-form.json`
records fields that can no longer be filled. The PDF Toolkit does not
reproduce this, and its tests do not expect it.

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
  LaTeX pages pass `{ rest: 'text' }` and `{ rest: 'tex' }` to the hash
  functions, so everything after `#text=` or `#tex=` is the value, `&`
  included, as links typed by hand for the old pages expect.
- `download.ts`: `downloadBlob`, `downloadBytes`, `downloadText` and
  `downloadUrl` save a file through a temporary link.
- `clipboard.ts`: `copyText`, with a fallback for older browsers, and
  `copyPng`. Both report whether the copy worked; the page shows any message.
- `files.ts`: `readBytes`, `readText` and `decodeText` (UTF-8, or UTF-16 with
  a byte order mark), and type checks such as `looksLikePdf`, `isPng`,
  `isJpeg`, `isPdfFile` and `isHeicFile`.
- `lazy.ts`: `lazy()` loads code on first use and keeps it; a failed load is
  not kept and rejects with `ReloadNeeded` ("The page was updated; reload it
  to continue."). `needsReload` also recognizes the browsers' own messages.
- `ranges.ts`: `parseRanges` reads page ranges such as `1-3, 7, 10-`.
- `pdfjs.ts`: pdf.js from npm, set up once: `openPdf` with the one shared
  `PDFWorker`, and `needsPassword`. The PDF Toolkit's `render/pdfjs.ts` and
  OCR build on it.
- `color.ts`: `validHex`, `normalizeHex` (also reads `#abc` and hex without
  `#`), `hexToRgb`, `luminance` and `contrastRatio` for `#rrggbb` colors.
  `src/ui/` uses these too and does not re-export them.
- `zip.ts`: `zip` writes a ZIP file with entries stored uncompressed and
  UTF-8 names, for files that are compressed already (PDFs, images).
- `export/`: writes a `Drawing` as SVG (`svgMarkup`), PDF (`drawingPdf`, or
  `pdfDocument` for several pages), EPS (`drawingEps`) or PNG (`drawingPng`,
  with `setPngDpi` for the print resolution). `crc32` is here too. The
  options that reproduce the QR Code and Barcode pages' files are in
  `tests/fixtures/shared/exports.json`. With `shareContents: true`, `pdfDocument`
  gives pages with the same content string one shared content stream, so 100
  identical pages cost little more than one.
  `export/svg-image.ts` turns an SVG element drawn by a library into an SVG
  file (`svgFile`) or a PNG (`svgPng`, after checking `fitsCanvas`); the LaTeX
  and Diagram Scratchpads use it.

A `Drawing` is in drawing units with y pointing down. The writers draw its
parts in this order:

- `bg`: background color, or null for none.
- `rects`: filled rectangles in the ink color `fg`.
- `groups`: stroke, circle and fill groups, in list order.
  - A stroke group (`type: 'stroke'`) has a color, a width, an optional
    `dash` list and `dashOffset`, a `cap`, a `join` and a `path` of `M`, `L`,
    `A` and `Z` commands. `A` is a circular arc around a center, from one
    angle to another in degrees. Angles grow clockwise on the page, and an
    arc is at most one full turn. SVG writes one `<path>` per group with
    native arcs. PDF and EPS set the color, width, cap, join, a miter limit
    of 4 and the dash and its offset for each group, then write `m`, `l`, `c`
    and `h` (`moveto`, `lineto`, `curveto` and `closepath` in EPS). PNG
    strokes on the canvas. The dash offset is brought into one cycle of the
    pattern, so negative and large offsets wrap around.
  - A circle group (`type: 'circles'`) has a color and a list of
    `[cx, cy, r]`. SVG writes `<circle>` elements inside a `<g>`; PDF and EPS
    write each circle as four Bézier curves.
  - A fill group (`type: 'fill'`) has a color and a `path` with the same
    commands, filled with the nonzero rule. Every subpath is filled as if
    closed. Shaded strips and boxes over a grid are fill groups.
- `texts`: in `fg`, set in Helvetica in PDF and EPS.

Groups in each format:

- PDF and EPS write arcs as cubic Bézier curves of at most 90 degrees each,
  within 0.000273 r of the circle (0.03 mm at a radius of 100 mm).
- Zero-length segments and subpaths that do not move are left out of every
  format, because PDF, PostScript, SVG and canvas disagree on whether they
  draw a dot. Draw dots as circles.
- Width 0 is a hairline, and its thickness depends on the device: one device
  dot in PDF and EPS (very thin on a fine printer), one CSS pixel in SVG
  (`stroke-width="1"` with `vector-effect="non-scaling-stroke"`) and one
  pixel in PNG. Printable presets should use a real width. A dashed hairline
  throws a `RangeError`, because SVG would measure its dashes in CSS pixels.
- In PNG a line is at least one pixel wide. A stroke group made only of
  horizontal and vertical lines gets a whole-pixel width, and its lines are
  moved to whole pixels so they stay sharp. A line inside the drawing, its
  edges included, stays fully inside the canvas even when the canvas size
  was rounded down (A4 at 300 dpi is 2480 pixels for 2480.31), so a frame on
  the page edge is equally thick on all four sides. Other stroke groups are
  drawn where they are. Fill subpaths made of horizontal and vertical lines
  have their corners rounded to whole pixels.
- A drawing with groups and no rectangles has no empty rectangle path. A
  drawing without groups is written byte for byte as
  `tests/fixtures/shared/exports.json` expects.
- `paths.ts` has the path handling the writers share (`subpaths`,
  `strokeStyle`, `arcBeziers`), with its own tests.
  `tests/shared-export-groups.spec.ts` checks the PNG pixels in Chromium and
  renders a PDF with shared content streams in pdf.js.

Nothing in `src/shared/` shows UI. Messages such as toasts belong to the UI
components in `src/ui/`.

`tests/fixtures/shared/exports.json` holds the files the legacy QR Code and
Barcode pages saved, with the drawing and the options of each case. It is
frozen. `src/shared/export/legacy.test.ts` and the QR Code and Barcode unit
tests compare the SVG, PDF and EPS writers with it, and
`tests/shared-exports.spec.ts` checks the PNG size and resolution in
Chromium.

## Dependencies

- Versions are pinned exactly (`npm install --save-exact`), and
  `package-lock.json` is committed.
- TypeScript stays on 6.0 because typescript-eslint 8 supports `typescript`
  below 6.1 only.
- Prettier skips Markdown and `dist/`. ESLint and Prettier also skip
  `.claude/`.
- A dependency update also updates the versions named in the README (the
  tool sections and the license table) and in the tool's `LICENSE-*.txt`
  files. `src/versions.test.ts` finds every `name 1.2.3` claim in both (the
  name is a link text, inline code or a word, the version may have a `v`)
  and compares it with the top-level copy in `package-lock.json`
  (`node_modules/<name>`). `packageNames` maps names that differ from the
  package (`pdf.js`, `libheif` for `libheif-js`), and `fileNames` points a
  claim in one file at a nested copy (`pako` in `LICENSE-jspdf.txt`). A
  `@fontsource` claim covers each `@fontsource` package whose font is named
  before it on the line, and the QR Code generator is checked against its
  vendored file. In the README every name must be known: a new one needs an
  entry in `packageNames` or `notOnNpm`. In a LICENSE file, names that are
  not packages (Graphviz, libpng) are left alone.
- `.github/dependabot.yml` asks Dependabot for npm and GitHub Actions updates
  every Tuesday at 10:17 Pacific time. npm minor and patch updates come as one
  pull request; each major update comes on its own. The workflow names
  actions by major tag, so their updates are majors, one pull request per
  action, except `actions/upload-pages-artifact` and `actions/deploy-pages`,
  which come together. Those two run only on `main` (`deploy.yml`), so a pull
  request does not test them: after merging one, check that the deploy on
  `main` passed and the site still loads. npm updates
  keep exact versions (`versioning-strategy: increase`). Some packages get
  pull requests of their own: tesseract.js with tesseract.js-core and the
  `@mathjax/*` packages each as a group, and `@cantoo/pdf-lib`,
  `@cantoo/fontkit` and `@duckdb/duckdb-wasm` one by one, since each needs
  the manual steps below. Ignored: `typescript` 6.1 and later (see above),
  Mermaid minor and major versions (the Diagram Scratchpad stays on 12.4),
  `@types/node` major versions (Node 26) and `apache-arrow` major versions
  (DuckDB-Wasm 1.32.0 depends on `apache-arrow` ^17, and the Data Query must
  use the same copy). Change the ignore rules in that file when one of these
  reasons no longer holds.
- Dependabot does not update the packages pinned in `overrides` in a useful
  way: it leaves the overrides as they are, so an update of
  `@cantoo/pdf-lib`, `@cantoo/fontkit` or `tesseract.js` keeps the old
  versions of their dependencies. Update them by hand: run
  `npm view <package>@<version> dependencies` for the new version, set each
  override in `package.json` to an exact version inside the new range, run
  `npm install`, check `npm ls <dependency>`, update the license files listed
  below and in the README, and run the PDF and OCR tests. An update of
  `@duckdb/duckdb-wasm` also needs the extensions in
  `src/tools/query/extensions/` for its DuckDB version (see "Data Query").
- `pdf-lib` 1.17.1 is only used by the PDF tests and fixture scripts, which
  read and write files with it; nothing in the build uses it. The PDF Toolkit
  writes with `@cantoo/pdf-lib`, whose open-ended dependency ranges are
  pinned with `overrides` in `package.json`, and Fill & sign embeds fonts
  with `@cantoo/fontkit`. `src/tools/pdf/LICENSE-pdf-lib.txt` holds the
  notices of both and of the libraries they bundle; update it with them.
  The fonts of Fill & sign (Noto Sans from `@expo-google-fonts/noto-sans`,
  Dancing Script, Great Vibes and Caveat from `@fontsource`) have their
  licenses in `src/tools/pdf/sign/LICENSE-fonts.txt`.

- `tesseract.js` and `tesseract.js-core` are pinned to the same version
  (the npm `latest` tag of the core can lag behind), and the open-ended
  dependency ranges of tesseract.js are pinned with `overrides`.
  `src/tools/ocr/LICENSE-tesseract.txt` and `LICENSE-tessdata.txt` hold
  their notices, including the libraries compiled into the core.

## License

The repository is AGPL-3.0 (`LICENSE`). Vendored and npm code keeps its own
license; the README's license section lists the vendored file
(`src/vendor/qrcodegen/qrcodegen.ts`) and the npm code in the build.

## PDF Toolkit: removed pages

`tests/pdf-removal/` checks that pages removed from a document (deleted, or
left out of a split or an extraction) are not in any saved file. The page
passes them with the checks unchanged, and a change to the page or the writer
must keep it that way.

- `fixtures.ts` lists the fixture PDFs and what each page shows. Every object
  that belongs to one page carries a marker such as `QTMARK-P2-TEXT`.
  `npm run fixtures:pdf-removal` rewrites the PDFs in `fixtures/` from
  `make-fixtures.ts`, with the same bytes on every run.
- `removal.spec.ts` drops pages through an adapter and checks each saved PDF.
  No marker of a removed page may appear in the raw bytes, in inflated
  streams, in parsed strings and names, or in the strings of any decoded
  stream, and no object that belongs only to removed pages may remain. Each
  kept page must still draw its text, fonts and images, keep its field values,
  and keep its annotations other than links to other pages, with the data of
  embedded files.
- `adapters.ts` holds one adapter per implementation.
  `removePagesAndSave(page, fixture, removal)` opens the fixture in the page,
  carries out the `Removal` (delete, extract, or split by page, every n pages
  or by ranges given as `[first, last]`) with the page's own controls, and
  returns the saved PDFs.
- `pageAdapter` drives `pages/pdf/index.html`. To test another
  implementation, add its adapter to `adapters` in `adapters.ts` and leave the
  cases, fixtures and checks in `removal.spec.ts` as they are.
- `knownFailures` in `removal.spec.ts` lists checks known to fail, with the
  reason, keyed by adapter. A listed check that passes fails the run. The
  page's adapter has no entries.
- `inspect.ts` decodes streams with pdf-lib, which does not undo predictors,
  and adds PNG predictors and the 8-bit TIFF predictor itself. A page that
  writes images with another predictor or bit depth needs that decoding added
  there, or the kept-image check fails although the image is intact.
- `npm run test:pdf-removal` runs only these tests. CI runs them with the
  other page tests.

## PDF Toolkit

The Arrange page is `pages/pdf/index.html` with its code in `src/tools/pdf/`.
Fill & sign is `pages/pdf/sign/index.html` with its code in
`src/tools/pdf/sign/` (see "PDF Toolkit: Fill & sign" below).

- `model.ts` (the page list, every change a new list, kept for undo),
  `reorder.ts`, `ranges.ts`, `names.ts` (file names and page labels),
  `images.ts` (image placement, EXIF orientation) and `settings.ts`
  (`quick-tools:pdf`, in the legacy page's shape) are plain modules with unit
  tests. Splits are saved with `src/shared/zip.ts`.
- `writer/types.ts` is the interface the pages write PDFs through:
  `open`, `close`, `addImage` and `build` (`PdfWriter`), and for Fill & sign
  `openForm` and `fill` (`FormWriter`). `writer/build.ts` implements the first
  with `@cantoo/pdf-lib` and `writer/forms.ts` the second. The pages run them
  in `writer/writer.worker.ts` and `writer/sign.worker.ts` (both through
  `writer/serve.ts`) with `startWriter` and `startFormWriter` from
  `writer/client.ts`, and unit tests call them directly. Fill & sign has its
  own worker so that the Arrange page does not load the font code.
- `writer/strip.ts` cleans a document before its pages are copied, so removed
  pages cannot come along (see "PDF Toolkit: removed pages" above). It prunes
  the resources of pages, forms, tiling patterns and Type 3 fonts to the names
  their content uses, plus the names used by what borrows those resources
  (forms, Type 3 glyphs, soft mask groups and tiling patterns without
  `/Resources`), and drops GoTo actions and internal links. Its unit tests
  cover the cases the removal fixtures do not.
- `render/pdfjs.ts` sets up pdf.js from npm with its module worker and its
  renderer worker, so previews are drawn off the page's thread. Every
  document shares one `PDFWorker`. pdf.js starts a renderer worker for each
  open document, so `DisplayDocs` keeps at most `OPEN_LIMIT` documents open
  and opens others again from their bytes when their previews are drawn.
  `render/thumbs.ts` draws previews as cards come near the screen, one at a
  time.
- pdf.js and the writer load with the first file, through `lazy()` in
  `lazy.ts`. A failed load (a chunk gone after a deploy) is not kept, and the
  page says "The page was updated; reload it to continue." until a later load
  succeeds. The writer's worker posts `ready` when it starts: an error before
  that gets the same notice, and the next try starts a new worker if nothing
  was given to the failed one; an error after it says "The PDF writer
  stopped; reload the page."
- `Grid.tsx` is the page list with mouse, touch and keyboard moves;
  `PdfPage.tsx` holds the state and the rest of the page.
- `pdf/#sign` redirects to `pdf/sign/`, the Fill & sign page.

## PDF Toolkit: Fill & sign

One PDF at a time, saved whole: every page, its links and, unless flattened,
its form. Form fields are live inputs on the pages; signatures and text are
placed on the pages and written into their content, not as annotations.

- `geometry.ts`: how a page shows (the CropBox clipped to the MediaBox, and
  `/Rotate`) and the pdf.js viewport transform between PDF space and view
  units (points from the top left of the page as shown). Placements are kept
  in view units, so they land where they show on rotated and cropped pages.
- `text.ts` (WinAnsi, cleaning values, names, automatic font sizes, `/DA`,
  wrapping, today's date), `fields.ts` (kinds, values and the note above the
  field list, widgets in reading order), `placement.ts` (moving, resizing and
  the keys), `strokes.ts` (drawn strokes, cropping, white removal) and
  `settings.ts` (the saved style) are plain modules with unit tests.
  `types.ts` is the plain data the page and the writer exchange.
- `writer/form/` does the PDF work in the worker. `read.ts` reads the field
  model through the widgets on the pages (same-named fields are one field,
  invisible signed signatures are found through the field tree) and tells
  dynamic XFA (`/XFA` and no fields) from hybrid. `appearance.ts` draws
  looks: text, comb, multi-line and list fields with the field's own font,
  size, color, `/MK` background and border and `/MK /R` turn; check boxes
  and radio buttons keep the form's own looks, and one without a look for
  its state gets one drawn from `/MK`. `fonts.ts` picks the font: the
  field's `/DR` font when the reader supplies it and it can encode the text,
  else Helvetica, else Noto Sans (Latin with Vietnamese and IPA, Greek,
  Cyrillic, Devanagari; whole when the field stays fillable, a subset when
  the text goes into the page), added to `/DR` and `/DA`. Values are
  precomposed (NFC), since pdf-lib applies no mark positioning. Text
  Noto Sans lacks is drawn as a picture on an OffscreenCanvas
  (`textImage.ts`), and the page says so. `fill.ts` sets values (read-only
  fields never change, passwords are saved as a fixed mask without `/V`,
  text is cut to `/MaxLen`), draws looks for changed fields, for fields with
  a value and no look and, under `/NeedAppearances`, for every field, then
  removes `/NeedAppearances` when every field has a look. It removes `/XFA`
  from hybrid forms. `flatten.ts` turns each widget into one Form XObject
  whose `/BBox`, through its `/Matrix`, maps onto the widget's `/Rect`;
  signed signature fields stay fields. `place.ts` flattens fields under
  placed items first, then draws images and text (Helvetica, Noto Sans, or
  the page's picture of the text). `save.ts` warns about digital signatures,
  removes Reader extensions, recovers a lost `/Info` and drops objects
  nothing points to.
- The toolbar (open, zoom, page picker, add, download, a link to the
  signature tools) comes before `ToolColumns` with `outputFirst`, so on
  phones the open button and the first page are in the first screen.
- `SignPage.tsx` holds the state; `FieldInput.tsx` is a field's input on the
  page, `PlacedBox.tsx` a placed item (drag to move, corner handles to
  resize), `SignaturePanel.tsx` the Draw, Type and Image tabs and the preview
  that can be dragged onto a page, and `canvases.ts` draws pages near the
  screen with pdf.js (`drawPage` in `render/pdfjs.ts`, form widgets left out)
  and gives far pages' canvases back. The typed-signature fonts load from
  this site through their `@fontsource` CSS; Noto Sans is fetched by the
  worker, and by the page to show placed text in it.
- The saved style is `quick-tools:pdf:sign`, `{ font, ink }`, as the legacy
  page kept it; legacy system font names fall back to the default font.
- `#app` gets `data-ready` once the page has rendered. Page tests use the
  fixtures in `tests/pdf-sign/fixtures/`, written by
  `npm run fixtures:pdf-sign` (`tests/pdf-sign/make-fixtures.ts`): pages
  turned 90, 180 and 270 degrees and a page with a CropBox away from the
  origin, a form with every kind of field, and dynamic and hybrid XFA forms.
  Placed items carry their view rectangle in `data-view`.

## Image Toolkit

The page is `pages/image/index.html` with its code in `src/tools/image/`.

- `containers.ts` reads size, orientation, ICC profile, CICP values and
  metadata from JPEG, PNG, WebP and HEIF (HEIC and AVIF) files without
  decoding them, including HEIF `Exif` items (through `iloc`), clean aperture,
  and `irot` and `imir` (mode 0 flips top and bottom, mode 1 left and right).
  `displayOrientation` is how a file is shown; `orientation` is what is left
  to apply after decoding (1 for HEIC, which libheif turns itself). HEIC
  shows its `clap` size (libheif crops), AVIF its `ispe` size (the decoder
  does not); `pixels`, the larger of the two, is what the size limit and the
  worker pool count. PNG `iCCP` profiles inflate to at most 4 MB, fed in
  16 KB slices so a bomb stops after one short step. `icc.ts` parses profiles; `color.ts` converts matrix-and-curve
  and gray profiles to sRGB (re-encoded files carry no profile). `strip.ts` is
  "Remove metadata only", `pixels.ts` orientation and cropping, `resize.ts`
  the output size, `names.ts` file names, `settings.ts` the saved settings
  (`quick-tools:image`) and `summary.ts` the file list's facts (exifr's lite
  build). All have unit tests.
- `worker/process.ts` is what a worker does with one file. `worker/codecs.ts`
  loads each codec on first use from the jSquash packages' single-thread
  builds, importing the codec modules and their WASM files (`?url`) directly,
  so the multi-threaded builds never enter the bundle. libheif's script and
  WASM file are served unmodified (LGPL-3.0): the worker fetches the script
  and runs it with `new Function`, since a module worker cannot use
  `importScripts`. The worker is bundled as one file (Vite's default worker
  format inlines dynamic imports), so the codecs' JavaScript loads with it and
  only the WASM files load per codec.
- `worker/pool.ts` runs at most two workers, an image above 40 million pixels
  alone, and replaces a worker after a large image or a failed job.
- Test images are in `tests/fixtures/image/`, written by
  `npm run fixtures:image` (`make-fixtures.ts`). The HEIC, AVIF and Display P3
  files come from macOS `sips` and are left as they are elsewhere.
  `tests/image.spec.ts` is the page test.

## OCR

The page is `pages/ocr/index.html` with its code in `src/tools/ocr/`.

- `langs.ts` (the shipped languages and their files), `settings.ts`
  (`quick-tools:ocr`), `pages.ts` (page ranges, limits, image sizes),
  `text.ts` (page markers, file names), `overlay.ts` (where a text-only page
  goes on an original PDF page, for any /Rotate and CropBox) and `rtl.ts` are
  plain modules with unit tests.
- `engine.ts` runs tesseract.js 7 in a web worker with nothing from a CDN: the
  worker script and the LSTM core builds are `?url` assets, and the language
  data comes from `ocr/lang/`. The worker starts from a small blob script that
  loads the core picked by `wasm-feature-detect`, points it at its `.wasm`
  file and sends Tesseract's stderr to `console.debug`.
- `run.ts` draws page images (images through `createImageBitmap`, PDF pages
  at 300 dpi with pdf.js on the page's thread, since the pixels are needed)
  and recognizes them with up to two workers. With the automatic layout, a
  page with fewer than 150 words is read again as a single block (PSM 6), and
  the result that reads more is kept, since a skewed page can lose lines.
  Auto-rotate tries a small copy turned 90, 180 and 270 degrees when a page's
  mean confidence is under 60. Cancel ends the workers, and they also end 30
  seconds after a run. Images above `MAX_IMAGE_PIXELS` (100 million) are
  refused after reading their size with an `<img>`, before anything is
  decoded; others are decoded whole and scaled when drawn.
  "Skip pages that already have text" needs `MIN_EXISTING_TEXT` (100)
  characters on a page. `run.ts`, pdf.js and the writer load through
  `lazy()`.
- `searchable.ts` writes the searchable PDF with `@cantoo/pdf-lib` in
  `searchable.worker.ts`: Tesseract's image PDFs merged, or Tesseract's
  text-only pages drawn over the original pages as forms. Before that,
  `rtl.ts` rewrites Tesseract's right-to-left words (logical order, mirrored
  matrix) into visual order with an ordinary matrix, each word with its space
  at its left end, each line left to right. PDFKit, PDFium and Poppler then
  extract Arabic in logical order; pdf.js gives each word in logical order
  but lists the words of a line from left to right.
- `tests/ocr/` holds the known-answer fixtures (300 dpi PNGs of a paragraph in
  each language, a page of English and Arabic lines, a two-page scanned PDF
  with a CropBox and a /Rotate 90 page, the same with a text footer, a PDF
  with a text page, and Tesseract's own PDFs for the unit tests). The two
  skewed images are kept as they are; the script does not write them.
  `npm run fixtures:ocr` writes them again with Chromium and tesseract.js in
  Node. `tests/ocr.spec.ts` checks the character error rate per language,
  reads the searchable PDF back with pdf.js, and fails on requests to other
  hosts.

## Graph Paper

`pages/graphpaper.html`, code in `src/tools/graphpaper/`. All lengths are
kept in millimetres; the units setting only changes how they are shown and
typed. Line weights and dot sizes are in points.

- `settings.ts` holds every setting with its default and limits, the saved
  state (`quick-tools:graphpaper`, the settings object as is) and the share
  link. The link has the general keys plus only the current paper type's keys
  (`s` is that type's main spacing), lengths written with their unit (`5mm`,
  `0.25in`). Unknown keys and bad values are ignored, value by value.
- `geometry.ts` turns settings into a `Sheet`: line segments, arcs, frames,
  dot centers and axis numbers in millimetres, already clipped to the grid
  area with `clip.ts` (Liang-Barsky for lines, circle and rectangle
  intersection for polar rings). Nothing relies on clipping paths. A page
  with more than `MAX_ITEMS` dots or lines is refused with a message.
- `output.ts` makes the shared `Drawing` (minor group, major group with the
  frames, axis group at twice the major weight, dots in the major color),
  the PDF through `pdfDocument` with `shareContents: true`, the SVG with its
  size in mm or inches, and the file names. `preview.ts` adds the page
  outline and the margins, which are not exported.
- `output.test.ts` compares one SVG per paper type with
  `tests/fixtures/graphpaper/<type>.svg` (Vitest `toMatchFileSnapshot`, on a
  small custom page). After a change that is meant to alter the drawing, run
  `npx vitest run src/tools/graphpaper -u`, look at the new files and commit
  them with the change.

## Data Query

`pages/query/index.html`, code in `src/tools/query/`. DuckDB-Wasm 1.32.0 (`eh`
build only) runs in a Web Worker; `engine.ts` holds everything that talks to
it and is loaded only when a file is opened or a query runs.

- Page policy. The shell's `<meta http-equiv="Content-Security-Policy">` sets
  `default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'`, `worker-src
  'self' blob:` and `connect-src 'self'`. The DuckDB worker starts from a
  `blob:` URL that calls `importScripts` on the worker script, so it inherits
  the policy; a worker loaded from a plain URL would take its policy from
  response headers, which GitHub Pages does not send. Every asset the page
  uses (WASM, worker, extensions) comes from the site through Vite `?url`
  imports. Code in the page may not use `Function()` or `eval`: Arrow's
  builders do, so `excel.ts` builds Arrow columns from typed arrays. A query
  naming an `https://` path still makes the browser attempt the request,
  which the policy refuses; `tests/query.spec.ts` checks that every such
  request fails with `csp`.
- DuckDB settings. Extension autoload, autoinstall and community extensions
  are off and `lock_configuration` is on (`SETTINGS` in `limits.ts`).
  `INSTALL`, `LOAD` and `UPDATE EXTENSIONS`, also behind `PREPARE`, are
  refused before they reach DuckDB (`isExtensionStatement` in `sql.ts`).
- Extensions. The json and parquet readers are extensions in this build.
  DuckDB's signed `wasm_eh` builds for DuckDB 1.4.3 are committed in
  `src/tools/query/extensions/`, loaded by URL before the settings are
  locked. `extensions/SOURCES.md` lists their download addresses and SHA-256
  values, and `extensions.test.ts` checks the files against them. To update
  them with `@duckdb/duckdb-wasm`, download both files for its DuckDB version
  from `https://extensions.duckdb.org/<version>/wasm_eh/<name>.duckdb_extension.wasm`,
  replace them, and update `SOURCES.md` and the test.
- Results. `engine.run` describes the last statement (plain `DESCRIBE`, then
  as a subquery) and streams `SELECT COLUMNS(*)::VARCHAR` over it, so values
  and type names are DuckDB's own. A statement that cannot be described
  (`CALL`, `PRAGMA`, `INSERT ... RETURNING`) runs whole with `query()`,
  because streamed results lose ENUM dictionaries; its Arrow table is kept,
  and Export copies it into a helper table and runs `COPY` on that instead of
  running the statement again. The helper table gets a name no table has
  (`__quick_tools_export_<n>`, checked first) and only that table is dropped.
  It is a regular table, because DuckDB-Wasm's Arrow insert cannot make a TEMP
  one. `errors.ts` unwraps DuckDB's JSON errors and removes the
  SQL the page puts around a statement from `LINE n:` excerpts.
- Tests in Node. `tests/fixtures/query/duckdb.ts` opens DuckDB-Wasm's
  blocking Node build with the same extensions and settings. That build
  downloads a missing extension into `~/.duckdb`, so while the extensions
  load, `HOME` points at a temporary folder holding the committed files and
  nothing is fetched. In Node, `COPY ... TO` writes to the real file system.
  `npm run fixtures:query` writes the fixtures in `tests/fixtures/query/`
  with the same bytes on every run.
