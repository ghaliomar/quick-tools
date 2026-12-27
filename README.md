# quick-tools

A small collection of browser tools I use often, published at
<https://ghaliomar.com/quick-tools/>. Everything runs in the browser, and a
tool that sends data anywhere says so on the page.

## Tools

| Tool | What it does | Network |
| --- | --- | --- |
| [PDF Toolkit](https://ghaliomar.com/quick-tools/pdf/) | Merge, split, reorder, fill and sign PDFs. | Works fully offline |
| [Table Converter](https://ghaliomar.com/quick-tools/table.html) | Turn spreadsheet cells, CSV, Markdown or LaTeX into any of the others. | Works fully offline |
| [LaTeX Scratchpad](https://ghaliomar.com/quick-tools/latex.html) | Type an equation, see it rendered, save it as SVG or PNG. | Works fully offline |
| [OCR](https://ghaliomar.com/quick-tools/ocr/) | Copy the text out of photos, screenshots and scanned PDFs, or save a searchable PDF. | Works fully offline |
| [Graph Paper](https://ghaliomar.com/quick-tools/graphpaper.html) | Printable grid, dot, hex, isometric, polar, log and music paper as PDF, SVG or PNG. | Works fully offline |
| [Barcode Generator](https://ghaliomar.com/quick-tools/barcode/) | EAN, UPC, Code 128 and ITF-14 at print-accurate sizes. | Works fully offline |
| [QR Code Generator](https://ghaliomar.com/quick-tools/qr/) | Codes for links, Wi-Fi, contacts and more. | Works fully offline |
| [Image Toolkit](https://ghaliomar.com/quick-tools/image/) | Compress, resize and convert images, remove metadata and open HEIC photos. | Works fully offline |
| [Diff Checker](https://ghaliomar.com/quick-tools/diff/) | Compare two texts or files, with changed words highlighted. | Works fully offline |
| [Diagram Scratchpad](https://ghaliomar.com/quick-tools/diagram/) | Type WaveDrom, Graphviz or Mermaid source, see the diagram, save it as SVG, PNG or PDF. | Works fully offline |
| [Data Query](https://ghaliomar.com/quick-tools/query/) | Query CSV, JSON, Parquet and Excel files with SQL. Converts between JSON, YAML and TOML. | Works fully offline |

## How the site is built

The site is a Vite multi-page build written in strict TypeScript, with Preact
for the pages. Each tool has its code in `src/tools/<id>/` and an HTML shell
under [`pages/`](pages/), which mirrors the site: `pages/table.html` is served
at `table.html` and `pages/qr/index.html` at `qr/`. A tool registers itself
with a `meta.ts` file, and [`src/tools/registry.ts`](src/tools/registry.ts)
collects them, so there is no list of tools to edit. Shared code is in
`src/shared/` (storage, share links, downloads, SVG, PDF, EPS and PNG export)
and `src/ui/` (design tokens and Preact components).

The index page ([`src/index/`](src/index/)) lists the tools from the registry
in groups. The build renders the list to HTML, so it works without
JavaScript. A filter box narrows it: <kbd>/</kbd> focuses it, <kbd>Enter</kbd>
opens the first match and <kbd>Esc</kbd> clears it. The build also gives each
page its icon, drawn from the tool's icon in `meta.ts`.

Libraries come from npm at exact versions and are bundled into the site; no
page loads anything from a CDN. Project Nayuki's QR Code generator has no
official npm package, so its source is kept in [`src/vendor/`](src/vendor/)
(see the QR Code Generator section).

## Deployment

[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) runs the
linters, the build, the unit tests (Vitest) and the page tests (Playwright in
Chromium) on every pull request and every push to `main`. For `main` it then
deploys `dist/` to GitHub Pages at <https://ghaliomar.com/quick-tools/>, which
is why the Vite `base` is `/quick-tools/`.
[Dependabot](.github/dependabot.yml) opens update pull requests for npm
packages and GitHub Actions once a week.

## Development

Needs Node 26 (see [`.nvmrc`](.nvmrc)).

```bash
npm ci
npm run dev
```

The dev server runs at <http://localhost:5173/quick-tools/>. Other commands:

| Command | What it does |
| --- | --- |
| `npm run build` | Type-checks and builds the site into `dist/` |
| `npm run preview` | Serves `dist/` at <http://localhost:4173/quick-tools/> |
| `npm test` | Unit tests (Vitest), then a build and the page tests (Playwright) |
| `npm run test:unit` | Unit tests only |
| `npm run lint` | ESLint and a Prettier check |
| `npm run format` | Formats the code with Prettier |

The page tests need Playwright's Chromium, installed once with
`npx playwright install chromium`. The other scripts in
[`package.json`](package.json) run parts of the test suite or write test
fixtures again.

### Adding a tool

1. Create `src/tools/<id>/meta.ts`. Its default export gives the tool's name,
   path, description, filter keywords, the file types it opens, the hosts it
   sends data to, and its group, position, icon and file types for the index
   page (the `ToolMeta` type in
   [`src/tools/types.ts`](src/tools/types.ts)).
2. Put the logic in plain TypeScript modules with unit tests next to them
   (`*.test.ts`), and the UI in Preact components.
3. Add an HTML shell for the page under `pages/`. The shell loads the tool's
   code with `<script type="module" src="/src/tools/<id>/main.tsx">`, which
   also ties the page to its icon. The build picks up every `.html` file under
   `pages/`, at any depth.
4. Add the tool to the table under [Tools](#tools), with the description from
   `meta.ts`, in the same order as the index page. A unit test fails when the
   table and the registry differ. The index page lists every registered tool
   on its own.

URLs, `#hash` share links and `localStorage` keys (`quick-tools:<id>`) stay
the same when a tool is rewritten. A tool that sends data to another site says
so on the page and lists the hosts under `network` in its `meta.ts`. The page
tests fail when a page contacts a host that isn't listed.

## Tool details

### PDF Toolkit ([`pdf/`](https://ghaliomar.com/quick-tools/pdf/))

Page-level PDF editing in the browser. Files are not uploaded.

- **Add** PDFs and images (JPEG, PNG, and anything else the browser can open,
  such as WebP, GIF or HEIC in Safari) with the button or by dropping them
  anywhere on the page. Every page appears as a preview, with a colored dot
  for the file it came from. Previews are drawn as they scroll into view, in
  pdf.js's worker threads, so files with hundreds of pages open quickly and
  the page stays responsive.
- **Arrange.** Click to select (<kbd>Shift</kbd> for a range,
  <kbd>Ctrl/⌘</kbd> to add or remove one, <kbd>Ctrl/⌘+A</kbd> for all), drag
  to reorder, rotate, delete, or move the selection to the start or end, or one
  place earlier or later (<kbd>Alt/⌥+←</kbd> / <kbd>→</kbd> on a focused page;
  <kbd>↑</kbd> / <kbd>↓</kbd> move by a row). Separate selected runs each step
  past their neighbour and keep their order. On touch screens, press and hold a
  page (or the selection) for a moment to pick it up, then drag it; moving the
  finger into the top or bottom edge of the screen scrolls, lifting it without
  moving cancels, and a quick swipe still scrolls as usual. On phones and small
  tablets the page toolbar stays at the top of the screen. Screen readers hear
  where moved pages ended up. Each page also has its own rotate and delete
  buttons (on small touch screens, on the selected page). *Undo*
  (<kbd>Ctrl/⌘+Z</kbd>) steps back through every change; removing a file's chip
  removes its pages.
- **Save** everything as one PDF, or only the selected pages.
- **Split** into one file per page, every N pages, or ranges such as
  `1-3, 4, 5-` (page numbers follow the order on screen), downloaded as a ZIP.
- **Images** become pages on A4 or US Letter (picked from the browser's
  language, and changeable) or at the image's own size, with an optional 1 cm
  margin, turned to landscape when wider than tall. Phone photos are turned
  upright using their EXIF orientation, which PDFs would otherwise ignore.
- **Fill & sign** is on its own page,
  [`pdf/sign/`](https://ghaliomar.com/quick-tools/pdf/sign/), linked from the
  Arrange page; old `pdf/#sign` links go there. It works on one PDF at a time
  and saves the whole document, so its pages, links and form stay intact.
  - *Forms.* Every field appears as a live input on the page: text (multi-line,
    maximum length, comb and password fields included), check boxes, radio
    buttons, drop-downs (editable ones too) and list boxes (multi-select too).
    Read-only fields are shown locked and required ones marked; a field list
    beside the pages names each field (by its tooltip when it has one), gives
    its page and jumps to it. Choices show their display names and save their
    export values. Saved fields get fresh appearances, so readers that do not
    draw fields themselves still show the values: text in the field's own
    font when it can show the text, Helvetica otherwise, and Noto Sans
    (embedded) for other Latin letters (Vietnamese and IPA included), Greek,
    Cyrillic and Devanagari. Text Noto Sans does not have either (Chinese,
    Arabic, Hebrew and so on) is saved as a picture of the text in the field,
    and the page says which characters. In a fillable save, macOS Preview may
    draw its own text over that picture for such values (and for comb
    fields); a flattened save is not affected. Saved text is drawn without the
    font's mark positioning, so a combining mark over or under a letter can
    sit slightly off; letters are precomposed first where Unicode has a
    single character for them. A fillable save with such text embeds the
    whole font (about 325 KB), so later edits in other readers can use it; a
    flattened save embeds only the letters used. Check boxes
    and radio buttons keep the form's own look (one is drawn from the field's
    own settings when the form has none, as with LaTeX hyperref check boxes),
    and fields sharing a name are all updated. Forms that ask readers to draw
    their fields (`/NeedAppearances`), and fields with a value but no look or
    an out-of-date one, get looks for every field. Password fields save a
    fixed row of asterisks, never the password or its length. On request the
    form is flattened into the page, each field as one drawing in its own
    rectangle (hidden fields stay hidden; fields that hold a digital
    signature stay real signature fields, even invisible ones), and flattened
    fields leave no old values in the file. Forms that also carry an XFA
    (Adobe LiveCycle) version have it removed on saving, so readers show the
    values, and the page says so; dynamic XFA-only forms are recognized and
    explained, since only Adobe software can display them. Saving a PDF that
    already carries a digital signature invalidates it (the page warns), and
    Adobe Reader extensions, which any change breaks, are removed with a note.
    Document, page and link actions (JavaScript, `/AA` triggers, Launch and
    URI actions) are kept in the saved file but never run on the page. A
    plain save also keeps the `/A` and `/AA` actions of fields and widgets;
    only flattening drops them, with the fields it flattens.
  - *Signatures.* Draw one with a mouse, pen or finger (smoothed, with undo),
    type a name in one of three handwriting fonts that come with the page
    (Dancing Script, Great Vibes, Caveat), or use an image (a paper-white
    background can be made transparent). Drag it onto a page, press *Sign
    here* on a signature field, or use *Add signature* to place it on the
    page chosen in the toolbar. Move it by dragging or with the arrow keys, to
    another page with <kbd>Page Up</kbd> / <kbd>Page Down</kbd>, resize it
    from the corners or with <kbd>+</kbd> / <kbd>−</kbd> (proportions kept),
    and place as many as needed. Form fields under a signature or text are
    flattened so they can't cover it. The page says plainly that this is a
    picture of a signature, not a cryptographic digital signature.
  - *Text*, such as a name or today's date in the browser's format, in any
    size and color, placed and moved the same way. It's real text: Helvetica,
    or Noto Sans for other scripts, and a picture when neither has the
    characters.
  - Zoom in and out or fit pages to the width; on small screens the toolbar
    keeps a zoom menu and pages keep a readable minimum size.
  - Positions are exact on rotated pages, on pages whose visible area
    (CropBox) doesn't start at the corner and on pages whose drawing
    instructions leave the graphics state changed. Nothing typed, drawn or
    uploaded is stored; only the typed-signature style and ink color are
    remembered, under `quick-tools:pdf:sign`.
  - *Limits.* Encrypted PDFs (even ones that open without a password but
    restrict editing) can't be filled in or signed here, because the editing
    library can't save them. The form-field limits listed below apply to
    arranged files, not to Fill & sign, which keeps the form.
- **Remembers** the split and image options in `localStorage` under
  `quick-tools:pdf`. Files are never stored.

Pages removed from a document are not in the saved file. A PDF library copies
everything a page refers to, and plenty can lead from one page to another:
links, form buttons, page actions, comments and their replies, form-field
groups, article threads, and resource lists shared by every page (which name
each page's images). So a deleted page, or its images or form values, could
otherwise travel along hidden inside the saved file. Before copying, each
page's resources are cut down to what its own content uses, and every reference
the page can reach that leads to another page, the page tree, another page's
comments or a form-field group is cut. Internal links and other actions that go
to a page of the file (form buttons and page actions with a GoTo) are removed
as a result; web links are kept. Type 3 fonts keep only the resources their
glyphs draw with, and resources that glyphs or soft masks borrow from the page
are kept. PDFs whose page structure is damaged (so the previews and the saved
file could disagree about which page is which) are refused.

Keyboard: the page list is one tab stop; arrow keys, <kbd>Home</kbd> and
<kbd>End</kbd> move between pages and <kbd>Space</kbd> selects.

Limits: encrypted PDFs (password-protected, or with editing restrictions) are
refused with an explanation, because their pages can't be copied into a new
file. Bookmarks and links between pages are dropped, and form fields keep their
look and values but can't be filled in the saved file.

How it's built: [pdf.js](https://github.com/mozilla/pdf.js) 6.5.438 (Apache
2.0, full text in
[`src/tools/pdf/LICENSE-pdfjs.txt`](src/tools/pdf/LICENSE-pdfjs.txt), linked
from the page) draws the previews. It comes from npm (`pdfjs-dist`), reads
files in its module worker and draws pages in its renderer worker on an
OffscreenCanvas. [@cantoo/pdf-lib](https://github.com/cantoo-scribe/pdf-lib)
2.11.1 (MIT), a maintained fork of pdf-lib with the same API, builds the new
files in a worker of its own. pdf.js and the writer load with the first file.
Fill & sign's writer runs in a worker of its own too, with
[@cantoo/fontkit](https://github.com/cantoo-scribe/fontkit) 2.0.12 (MIT) to
embed Noto Sans. The license notices of both and of the libraries they bundle
are in
[`src/tools/pdf/LICENSE-pdf-lib.txt`](src/tools/pdf/LICENSE-pdf-lib.txt),
linked from both pages. The fonts of Fill & sign come from npm under the SIL
Open Font License 1.1, with their notices in
[`src/tools/pdf/sign/LICENSE-fonts.txt`](src/tools/pdf/sign/LICENSE-fonts.txt).
The code is in [`src/tools/pdf/`](src/tools/pdf/).

### Table Converter ([`table.html`](https://ghaliomar.com/quick-tools/table.html))

For moving a table from a spreadsheet into a paper, a README or a web page
without retyping it.

- **Input.** Paste cells from Excel, Google Sheets or Numbers, paste CSV, a
  Markdown table or a LaTeX table, or open or drop a `.csv`, `.tsv`, `.txt`,
  `.md` or `.tex` file. A byte order mark at the start of a file is dropped.
  The format (tab, semicolon, comma or pipe separated, Markdown or LaTeX) is
  detected and can be set by hand. Quoted cells with line breaks, tabs or `""`
  are read the way spreadsheets write them, and a stray quote stays as text.
  Short rows are padded with empty cells. The Tab key types a tab.
- **Merged cells.** A table pasted from a spreadsheet or a web page keeps its
  merged cells: the page reads the clipboard's HTML as well as its text. The
  HTML is parsed into an inert document and only the cell text is used. It is
  laid out as a browser would: rowspans stop at the end of their `<thead>`,
  `<tbody>` or `<tfoot>`, hidden rows are left out, and text that Excel lets
  spill into empty cells is not a merge. The HTML is used only when the paste
  replaces the whole input in Auto-detect and the clipboard's plain text holds
  the same cells, either as spreadsheets write them or exactly as a browser
  writes that HTML as text (a caption on the first lines is set aside). In
  the second case the HTML must also lay out as a full rectangle: a rowspan
  over a hidden row shifts later cells in a way the text cannot show. The
  clipboard must hold one table and nothing else. Otherwise the text is used
  and the info line says why. Editing the pasted
  text drops the merges, and the info line says so until the next table
  arrives. The merges are kept across reloads.
- **LaTeX input.** `tabular`, `tabular*`, `tabularx`, `longtable` and `array`,
  in a `table` float or not, are found by `\begin{…}` and the matching
  `\end{…}`, also inside a group such as `{\small …}` or in math such as
  `A = \left(\begin{array}…`. A table quoted in a cell of CSV or tab-separated
  data is read as data. The column spec sets the alignments (`l c r`, `p{…}`,
  `X`, `S`, `w{…}{…}`, `*{n}{…}`, `|`, `@{…}`). `\multicolumn` and `\multirow`
  become merged cells; text written under a `\multirow`, where an empty cell
  belongs, is kept and ends the `\multirow`. A `tabular` or `minipage` in a
  cell stays in that cell. Rules and `%` comments are ignored. The usual
  escapes (`\&`, `\_`, `\textbackslash{}`, `~` and so on) are undone, and other
  commands stay as text and are listed in the info line. The rows above the
  first `\midrule`, or above an `\hline` that only rules off the header, are
  the header. The repeated head and the "continued" foot of a `longtable` are
  left out. `\verb|&|` is not understood: its `&` still starts a new cell.
- **Settings taken from the input.** Whether there is a header row, and a
  LaTeX table's style, `siunitx`, float, caption and label (so the page's own
  LaTeX output converts back unchanged), are set when a table arrives by
  pasting over the whole input, opening a file or the Example button. After
  that, each one is set again only when what the input says about it changes:
  editing `\caption{…}` updates the caption and nothing else. When the input
  becomes LaTeX by typing, by switching the format back to Auto-detect, or by
  restoring an `\end{…}`, only the options the LaTeX states are taken. A
  Markdown table in Auto-detect always has a header row. After a reload the
  saved settings win.
- **Limits.** Up to 16,384 columns and 2 million cells, or 4 million once
  short rows are filled out; a merged cell spans at most 1,000 columns. A
  bigger table gets a message instead of a conversion. A table too big for
  the browser's storage is not saved, so a reload starts empty instead of
  showing an older table.
- **Preview** of the parsed table, merged cells included (the first 200 rows
  and 200 columns; the output has all of them). Columns of numbers are
  right-aligned. The button above each column cycles left, center and right.
- **LaTeX output.** `booktabs` rules or a full `\hline` grid. Merged cells
  become `\multicolumn` and `\multirow`, with `\cline` or `\cmidrule` where a
  `\multirow` crosses a rule. Headings over several columns are centered, and
  a header of several rows gets `\cmidrule(lr)` under its group headings.
  Special characters (`& % $ # _ { } ~ ^ \ < > |`) are escaped; turn this off
  when cells already hold LaTeX such as `$x^2$`. *Align numbers on the decimal
  point* makes columns of plain numbers `siunitx` `S` columns with a matching
  `table-format` and braces their header cells. An optional `table` float
  takes a caption and a label; while escaping is on, the label drops
  `\ { } % #`. A row starting with `[` or `*` gets `{}` first, so LaTeX does
  not read it as an argument of the `\\` or rule before it. The note under the
  output lists the packages to load.
- **Markdown** (GitHub style) with alignment colons and padded columns. Pipes
  are escaped, line breaks become `<br>`, and text that reads as a `<br>` tag
  is written `\<br>`. Markdown needs a header row, so an empty one is added
  when the table has none.
- **HTML**: a `<table>` with `<thead>` (grown to every row its merged cells
  reach), `colspan` and `rowspan`, `scope` on merged headings, and inline
  `text-align` for centered and right-aligned columns.
- **CSV** follows RFC 4180: CRLF line ends, and fields with a comma, quote or
  line break quoted, with quotes doubled. **TSV** is quoted the way Excel and
  Google Sheets copy, so it pastes back cleanly. **JSON** is an array of
  objects keyed by the header row, with empty names as `Column N` and repeats
  as `name (2)`, keys in column order even for names like `2024`; without a
  header row it is an array of arrays. Values stay text, so `007` keeps its
  zeros.
- Markdown, CSV, TSV and JSON cannot merge cells: a merged cell's text goes in
  its top-left cell and the cells it covered stay empty. JSON keys join header
  rows, as in `Group / A`. The note under the output says so.
- **Copy** and **Download** (`table.tex`, `.md`, `.html`, `.csv`, `.tsv`,
  `.json`) use the generated text, so CSV keeps its CRLF line ends. Output
  over a million characters shows only its beginning in the box, with a line
  saying where it was cut; Copy, Download, and selecting the whole box and
  copying still give all of it.
- **Saved state.** The input and settings are kept in `localStorage` under
  `quick-tools:table`. There is no share link, since tables are often
  private.

Spreadsheet files (`.xlsx`, `.ods`) cannot be opened: copy the cells and paste
them. pdfLaTeX handles accented letters, but symbols outside Latin scripts
(CJK, emoji, most Greek) need XeLaTeX or LuaLaTeX.

### LaTeX Scratchpad ([`latex.html`](https://ghaliomar.com/quick-tools/latex.html))

For checking how an equation looks, or for getting an image of it to paste into
slides, documents or chat.

- **Live preview.** Renders about 0.7 s after typing stops.
  <kbd>Ctrl</kbd>+<kbd>Enter</kbd> (<kbd>⌘</kbd>+<kbd>Enter</kbd> on a Mac)
  renders at once. <kbd>Tab</kbd> inserts two spaces; <kbd>Esc</kbd> and then
  <kbd>Tab</kbd> moves to the next control.
- **Options.** Size (`normal` through `\Huge`) and an *inline* toggle, which
  renders in text style instead of display style. Sizes use the LaTeX factors
  (`\Large` is 1.44 times normal), and so do size commands typed in the
  equation.
- **Export.**
  - *Copy LaTeX*: the source.
  - *Share link*: a link to this page with the equation in the URL
    (`latex.html#tex=…`). Links typed by hand can contain a raw `&`, as in
    matrices.
  - *Download SVG* and *Download PNG*: a vector SVG, or a PNG at 300 dpi. Both
    are black on a transparent background. Normal size is 10 pt text, the
    LaTeX default, so the default `\Large` comes out at 14.4 pt. An equation
    with a tag (`\tag` or a numbered environment) is cropped to the equation,
    a gap and the tag. Tags need display style, so they are an error with
    *inline* checked.
- **Saved state.** The last equation, size and inline setting are kept in
  `localStorage` under `quick-tools:latex`. A `#tex=` link replaces the saved
  equation.
- **Errors.** MathJax error messages show under the preview, and the last good
  render stays on screen, dimmed. Nothing can be downloaded until the error is
  fixed. Colors must be names, `#hex`, `rgb()` or the color package's models;
  anything else, such as `\color{url(…)}`, is an error, since the browser
  could fetch it.
- **Dark mode.** The preview follows the system setting. Colors set in the
  equation stay as they are, so `\color{black}` is hard to read on the dark
  preview. Downloads always use black ink.

Rendering uses [MathJax](https://www.mathjax.org/) 4 with the MathJax TeX font
and its mhchem extension, all bundled into the page, so nothing is sent to or
loaded from other sites. MathJax (about 720 KB compressed) loads after the page
appears. Characters missing from the TeX font, such as accented letters in
`\text{}` or Chinese and Japanese text, are drawn in the system serif font; in
an SVG file they depend on the fonts of the computer that opens it.

The TeX packages are base, ams, amscd, bbox, boldsymbol (with `\bm` as another
name for `\boldsymbol`), braket, cancel, cases, centernot, color, colortbl,
configmacros, empheq, enclose, extpfeil, fontsizev3, gensymb, mathtools,
mhchem, newcommand, physics, textcomp, textmacros, unicode, units, upgreek and
verb. MathJax has no siunitx, xfrac (`\sfrac`), `\intertext`,
`\shortintertext` or TikZ. The packages that add links, CSS or raw HTML
(`html`, `texhtml`) or load code at run time (`require`, `autoload`) are left
out.

### OCR ([`ocr/`](https://ghaliomar.com/quick-tools/ocr/))

Copies the text out of photos, screenshots and scanned PDFs, and saves
searchable PDFs. Tesseract reads the text in the browser; files are not
uploaded.

- **Input.** Open or drop images (PNG, JPEG, WebP, BMP, or the first frame of
  a GIF) or one PDF, or paste an image with <kbd>Ctrl</kbd>+<kbd>V</kbd>
  (<kbd>⌘</kbd>+<kbd>V</kbd> on a Mac). Several images make one run, a page
  each. PDF pages are drawn at 300 dpi with pdf.js, and a page range such as
  `1-3, 5` picks pages. Files can be up to 50 MB, and a run takes up to 500 PDF
  pages. Images and pages larger than 10,000 px on a side, or 4096 × 4096 px in
  area, are scaled down first. Images above 100 million pixels are refused
  before they are decoded. Encrypted PDFs are refused.
- **Languages.** English, French and Arabic, in any combination, such as
  Arabic and English for a mixed page. Each language loads from this site the
  first time it is used (English 3.0 MB, French 0.7 MB, Arabic 1.7 MB), and
  Tesseract keeps it in the browser's IndexedDB.
- **Layout.** Automatic, single column, single block, single line or sparse
  text (Tesseract page segmentation modes 3, 4, 6, 7 and 11). On a page turned
  a few degrees, the automatic layout can drop most lines and still report a
  high confidence. So when it finds fewer than 150 words, the page is read
  again as a single block, and the result that reads more text is kept. A
  dense page that is skewed can still lose lines; *Single block* reads it
  whole.
- **Auto-rotate.** A page that reads poorly (mean confidence under 60%) is
  also tried on a small copy turned 90, 180 and 270 degrees. When one of those
  reads clearly better, the page is recognized again turned that way.
- **Text.** Plain text, with a marker line such as `--- Page 2 ---` before
  each page when there are several, and each page's mean confidence. *Copy*,
  or *Download .txt* as `<name>.txt` (`ocr.txt` for several images). Arabic
  stays in logical order, the order it is typed. In the text box each line
  sets its own direction (`dir="auto"`), so Arabic lines read right to left
  and others left to right. Copy and the `.txt` file have no direction marks
  (Tesseract's marks around Arabic lines on mixed pages are removed). A page
  with no text says so.
- **Pages.** Each page as Tesseract read it, with a box around every word.
  Words under 60% confidence have a dashed outline.
- **Searchable PDF.** For images, Tesseract's own PDF of each image (the image
  with invisible text over it), merged into `<name>-ocr.pdf`, or `ocr.pdf` for
  several images. For a PDF, Tesseract's text-only page for each recognized
  page is drawn over the original page with @cantoo/pdf-lib, and the original
  page content stays as it was. *Skip pages that already have text* leaves out
  pages where pdf.js finds at least 100 characters of text, and takes their
  text from the PDF; a short footer such as "Scanned with PhoneScan" does not
  count.
- **Arabic in the PDF.** Tesseract writes each right-to-left word in logical
  order with a mirrored text matrix, and pdf.js (Firefox) and PDFKit (macOS
  Preview) copy such words with their letters reversed. Before saving, the
  page rewrites those words in visual order with an ordinary matrix and draws
  each line from left to right, as most PDF writers do
  ([`rtl.ts`](src/tools/ocr/rtl.ts)). Each word keeps Tesseract's space, so
  words stay apart where their boxes touch. On the test fixtures, PDFium
  (Chrome), PDFKit and Poppler then extract the Arabic text in logical order;
  pdf.js gives every word in logical order but lists the words of each line
  from left to right. Acrobat Reader has not been checked.
- **Progress.** "Page 3 of 12", with *Cancel*, which stops the workers at
  once. Pages finished before Cancel stay. The workers also end 30 seconds
  after a run, which frees their memory (about 100 MB); the next run starts
  them again from the browser's cache.
- **Saved settings.** Languages, layout, auto-rotate and the skip setting are
  kept in `localStorage` under `quick-tools:ocr`. Files and text are not saved,
  and there is no share link.

On the test fixtures (a 12 pt paragraph at 300 dpi) the character error rate is
0% for English, 0% for French and 1% for Arabic; the tests allow 1%, 1% and 5%.
A page of mixed English and Arabic lines reads at 0%, and two pages turned 2.5
to 3 degrees at under 1% (the tests allow 5% and 3%). A Letter page of dense 11
pt text takes about 3.3 s on an Apple M5 laptop once the files have loaded.
Phones are several times slower.

How it's built: [tesseract.js](https://github.com/naptha/tesseract.js) 7.0.0
and [tesseract.js-core](https://github.com/naptha/tesseract.js-core) 7.0.0
(Tesseract compiled to WebAssembly, Apache 2.0) run in web workers, two for
runs of several pages on machines with four or more cores. The worker script,
the core and the language data all come from this site rather than from
jsDelivr, which tesseract.js uses by default. The build replaces those jsDelivr
addresses with a scheme no browser loads, so a path left unset fails instead
of reaching a CDN. The build copies the language
files from the `@tesseract.js-data` packages (tessdata `4.0.0_best_int`,
Apache 2.0) to `ocr/lang/`. Only the LSTM builds of the core ship, and the page
picks the relaxed SIMD, SIMD or plain build by feature detection. The first
English run loads about 4.1 MB: the 1.1 MB core, 3.0 MB of English data and
about 70 KB of compressed scripts. License texts are in
[`src/tools/ocr/LICENSE-tesseract.txt`](src/tools/ocr/LICENSE-tesseract.txt)
(tesseract.js, the core, Tesseract, and the libraries compiled into the core
or bundled with tesseract.js) and
[`src/tools/ocr/LICENSE-tessdata.txt`](src/tools/ocr/LICENSE-tessdata.txt),
both linked from the page; pdf.js and @cantoo/pdf-lib use the PDF Toolkit's
files. The code is in [`src/tools/ocr/`](src/tools/ocr/).

### Graph Paper ([`graphpaper.html`](https://ghaliomar.com/quick-tools/graphpaper.html))

Printable paper drawn at its exact size. The page is at the address of the old
Graph Paper page, so old links work. The drawing code is written for this page
and uses no library.

- **Paper types.** Square grid with a heavier line every N cells; dot grid;
  hexagons (flat or pointed top) by side length; isometric triangles at 30, 90
  and 150 degrees, as lines or dots; a grid with axes, tick marks and optional
  numbers, with the origin centered or placed by cell; lined paper (wide
  8.7 mm, college 7.1 mm, narrow 6.4 mm or custom) with an optional margin
  line; Cornell notes with a cue column and a summary area; engineering paper
  at 5 or 10 cells per inch with a header strip; music staves; polar paper
  with rings and spokes; and log or semi-log paper with 0 to 5 decades per
  axis, where 0 makes that axis linear.
- **Page.** Letter, A4, A3, Tabloid or a custom size from 50 to 1,200 mm per
  side, portrait or landscape, in mm or inches. The first visit uses Letter
  and inches in the US and Canada, A4 and mm elsewhere. Margins are the same
  on all sides or set per side. *Whole cells only* fits whole cells and
  centers them inside the margins; without it the grid starts at the top left
  and is cut at the margins.
- **Lines.** Weights in points for minor and major lines, dot size, colors,
  and an optional background color. Lines default to light grey (`#c8c8c8`
  minor, `#969696` major) at 0.4 and 0.8 pt. Lines are cut at the margins by
  geometry rather than with clipping paths, so the files hold only what is
  drawn. One page holds at most 50,000 dots or lines.
- **Exports.** PDF at the exact page size with 1 to 100 identical pages, which
  share one content stream: 100 pages of a 5 mm dot grid on A4 come to about
  470 KB, and most other papers to under 100 KB. SVG with its width and
  height in mm or inches. PNG at 150, 300 or 600 dpi with the resolution
  recorded in the file; 300 dpi on A4 is 2480 by 3508 pixels. PNG is turned
  off when the image would be too large for the browser to draw. Print at
  100% ("Actual size"), not "Fit to page".
- **Share link and saved state.** Every setting is kept in the address
  (`graphpaper.html#t=grid&p=a4&s=5mm&...`) and in `localStorage` under
  `quick-tools:graphpaper`. Unknown keys in a link are ignored.

Numbers on the axes are set in Helvetica, one of the standard PDF fonts, so no
font is embedded.

### Barcode Generator ([`barcode/`](https://ghaliomar.com/quick-tools/barcode/))

One-dimensional barcodes and sheets of labels, drawn to each format's
specification at print size. The encoders are written for this page and use
no library.

| Format | Holds | Typical use |
| --- | --- | --- |
| Code 128 | Basic ASCII text | Shipping labels, inventory, asset tags |
| GS1-128 | GS1 application identifiers, e.g. `(01)…(17)…(10)…` | Logistics labels: GTIN, dates, batch, SSCC |
| EAN-13 | 12 digits + check digit (+ add-on) | Retail products; books (ISBN) |
| EAN-8 | 7 digits + check digit | Small retail packages |
| UPC-A | 11 digits + check digit (+ add-on) | Retail products in the US and Canada |
| UPC-E | 6 digits + check digit (+ add-on) | Small packages in the US and Canada |
| Code 39 | Capitals, digits, space, `- . $ / + %` | Older industrial, library and ID systems |
| ITF-14 | 13 digits + check digit | Outer shipping cartons (GTIN-14) |

- **Check digits.** A missing check digit is added and a given one is checked.
  A wrong one is reported with a button that puts in the right one. An ISBN-10
  typed into EAN-13 becomes its 978 form, and 12 digits that could be a UPC-A
  code get a note with a button for their EAN-13 form (a leading 0).
- **Format details.** Code 128 picks the shortest mix of code sets A, B and C.
  Code 39 can add a mod 43 check character and turns a to z into capitals.
  ITF-14 can draw bearer bars, which enclose its margins.
- **UPC-E** takes 6 digits, 7 starting with the number system, all 8, or a
  12-digit UPC-A that can be shortened. The check digit comes from the
  expanded UPC-A. Each UPC-A has one standard UPC-E form; other forms are
  refused with a button for the standard one. Number system 1 works and gets
  a warning.
- **Add-ons** for EAN-13, UPC-A and UPC-E: 2 digits for an issue number, or 5
  for a book price (first digit 5 for US dollars, 90000 for no suggested
  price).
- **GS1-128.** Each application identifier goes in brackets before its data.
  Every element is checked against its AI for length, digits or the GS1
  character set, check digits, and dates and times. About 400 AIs are known,
  and other AIs in valid ranges are accepted with a warning. The symbol starts
  with FNC1, and an FNC1 follows every variable-length element except the
  last.
- **Size.** Bar width (the X-dimension) and height in mm, with a standard size
  for each format. Margins follow each specification. Warnings cover colors
  that scanners read badly, missing margins, sizes outside the specification
  and PNGs too large for a browser to draw.
- **Exports.** SVG, PDF and EPS come out at the exact print size. PNG is
  rendered at 96, 300, 600 or 1200 dpi with whole pixels per bar and records
  its resolution. Copy image puts the PNG on the clipboard, and Copy value
  copies the encoded digits.
- **Label sheets.** One value per line, with an optional add-on after a space
  for EAN-13, UPC-A and UPC-E. The PDF uses an Avery L7160, L7163, L7651, 5160
  or 5163 layout or a custom one, and can repeat each value, start at any
  label and draw label outlines. A barcode too wide for its label gets thinner
  bars, down to the format's minimum, and one too tall gets shorter bars.
  Lines with errors are listed and either skipped or block the download. One
  file holds at most 10,000 labels and 1,000 pages.
- **Saved state** goes in `localStorage` under `quick-tools:barcode`, and the
  label list under `quick-tools:barcode:batch`. A list too long to save gets
  a warning.

### QR Code Generator ([`qr/`](https://ghaliomar.com/quick-tools/qr/))

Makes QR codes in the browser. Code in [`src/tools/qr/`](src/tools/qr/).

- **Content types** (tabs): plain text or a URL, Wi-Fi (network name,
  password, security, hidden network), a contact as a vCard 3.0, and `mailto:`,
  `tel:` and `SMSTO:` codes. On every tab except Text, *Encoded text* shows
  what goes into the code.
- **Options.** Error correction L, M, Q or H (default M); the encoder uses a
  higher level when it fits at the same size, and the line under the preview
  says so, along with the version, size and byte count. Quiet zone in modules
  (default 4). Foreground and background colors, or a transparent background.
- **Warnings** for low contrast, light codes on dark backgrounds, a quiet zone
  under 4 modules, and text too long for the chosen level.
- **Exports.**

  | Export | Details |
  | --- | --- |
  | PNG | 256 to 4096 px. Each module is a whole number of pixels, so the actual size is shown under the setting. |
  | SVG | One path. |
  | Copy image | The PNG, on the clipboard. |
  | PDF, EPS | Vector, one page the width of *Print size* (in, cm or mm, quiet zone included). |
  | Text | Unicode half blocks for terminals and code blocks, with a version for dark backgrounds. |

  File names come from the content, such as `qr-wifi-homenet.png`.
- **Saved settings** in `localStorage` under `quick-tools:qr`. The Wi-Fi
  password is never saved.
- **Share link** (Text tab only): `qr/#text=…` opens the page with the text
  filled in. Everything after `#text=` is the text, `&` included. Other tabs
  have no link, so passwords and contact details stay out of browser history.

Encoding uses [Project Nayuki's QR Code generator library](https://www.nayuki.io/page/qr-code-generator-library)
(MIT), version 1.8.0. The author publishes no npm package for it, so the
upstream `qrcodegen.ts` is kept in
[`src/vendor/qrcodegen/`](src/vendor/qrcodegen/). The comment at the top of the
file lists the three small changes. To update it, copy the new upstream file
and make the same changes.

### Image Toolkit ([`image/`](https://ghaliomar.com/quick-tools/image/))

Compresses, resizes and converts images, and removes their metadata. Files are
processed in the page and are not uploaded.

- **Input.** JPEG, PNG, WebP, AVIF and HEIC/HEIF, opened or dropped: up to 200
  files per batch, 50 MB per file and 100 million pixels per image. Before
  processing, each row lists the size, the camera and date taken, a color
  profile other than sRGB, the metadata the file carries, and a warning when it
  has a GPS location.
- **Output.** The input's format (HEIC becomes JPEG), or JPEG, PNG, WebP or
  AVIF. JPEG and WebP take a quality from 0 to 100 and WebP can be lossless;
  AVIF takes a quality and a speed; PNG takes an OxiPNG level from 0 to 6.
  Transparent areas become white in JPEG.
- **Resize.** Keep the size, fit within a width and height, scale by a
  percentage, or make an exact size, cropping the edges to keep proportions.
  Resampling is Lanczos3. Images are only enlarged when *Allow enlarging* is on.
- **Orientation and color.** EXIF orientation is applied to the pixels, so the
  output is upright. Re-encoded files carry no metadata and no color profile,
  so images with another profile, such as Display P3 phone photos or Adobe RGB,
  are converted to sRGB first. Matrix-and-curve profiles are converted and
  colors outside sRGB are clipped; lookup-table profiles are left as they are,
  with a note. CMYK JPEG files are refused.
- **Remove metadata only.** Drops EXIF (with GPS), XMP, IPTC, comments and text
  chunks from JPEG, PNG and WebP files without re-encoding, so the image data
  stays byte for byte the same. The ICC profile stays, and an orientation other
  than 1 is written back as a minimal EXIF block. In JPEG files, data after the
  end of the image (some phones append extra images there) goes too. AVIF and
  HEIC files are skipped in this mode.
- **Results.** Each row shows the new size and the change in percent. The
  selected file shows before, after, or a split view with a slider, fitted or
  at actual size, with notes on what changed. Download one file, or all of them
  as `images.zip`.
- **Work** runs in up to two Web Workers, and an image above 40 million pixels
  runs alone, so the page stays responsive. *Cancel* stops it. Decoding uses
  WebAssembly instead of a canvas, so the canvas size limit of iOS Safari does
  not apply.
- **Saved settings.** The settings are kept in `localStorage` under
  `quick-tools:image`. Files are not saved, and there is no share link.

How it's built: the codecs come from [jSquash](https://github.com/jamsinclair/jSquash)
(MozJPEG, libwebp, libavif with libaom, OxiPNG, and the Rust png and resize
crates; Apache-2.0, notices in
[`src/tools/image/LICENSE-jsquash.txt`](src/tools/image/LICENSE-jsquash.txt)),
in their single-thread builds: the multi-threaded ones need cross-origin
isolation, which GitHub Pages cannot turn on. HEIC files are decoded by
[libheif](https://github.com/strukturag/libheif) 1.23.7 with libde265 1.0.15,
from the [libheif-js](https://github.com/catdad-experiments/libheif-js)
package (LGPL-3.0,
[`src/tools/image/LICENSE-libheif.txt`](src/tools/image/LICENSE-libheif.txt)).
Its script and WASM file are served unmodified as separate files, so they can
be replaced. [exifr](https://github.com/MikeKovarik/exifr) (MIT) reads EXIF for
the file list. Each codec's WASM file is served from the site and loads the
first time a file needs it. Sizes, gzipped: the worker's code 34 KB, JPEG
decoder 65 KB and encoder 60 KB, PNG decoder 86 KB, OxiPNG 77 KB, WebP decoder
50 KB and encoder 129 KB, AVIF decoder 345 KB and encoder 1.14 MB, resize 17
KB, libheif 528 KB, exifr 15 KB. The code is in
[`src/tools/image/`](src/tools/image/).

### Diff Checker ([`diff/`](https://ghaliomar.com/quick-tools/diff/))

Compares two versions of a text, such as code, a config file or a draft.

- **Input.** Paste into *Original* and *Changed*, or open or drop a file on
  either side. Dropping two files at once fills both sides, and *Swap*
  exchanges them. Files are read as UTF-8, or as UTF-16 when they start with a
  byte order mark. A binary file is rejected with a message. The comparison
  updates while typing.
- **Views.** *Side by side* or *Unified*. Changed lines are paired, and the
  changed words or characters in each pair are highlighted; lines with little
  in common are marked as a whole. Unchanged stretches fold away with 3, 10 or
  25 lines of context, or every line is shown. Clicking a fold opens it.
- **Navigation.** *Previous* and *Next*, or <kbd>p</kbd> and <kbd>n</kbd>. The
  summary counts the changes and the lines removed and added.
- **Ignore options.** *Ignore whitespace* leaves spaces, tabs and indentation
  out of the comparison. *Ignore case* compares letters without regard to
  case. *Ignore blank lines* does not count added or removed empty lines as
  changes.
- **Line endings.** Lines are compared regardless of line endings. The page
  says when the texts also differ in line endings (CRLF, LF, CR), a byte order
  mark or the final line break, or differ only in those. After an opened
  file's name, the page shows its line endings when they are not LF, and its
  byte order mark.
- **Patch.** *Copy patch* and *Download patch* give a unified diff of the exact
  texts, including differences the ignore options hide. An opened file keeps
  its line endings and byte order mark; edits made in the page take the file's
  style, or its most common line ending when it mixes them. The patch applies
  with `patch notes.txt < changes.patch`, and with `git apply` when both sides
  are files with the same name (headers `a/notes.txt` and `b/notes.txt`).
- **Large files.** The comparison runs in a web worker. When it takes more than
  half a second, a *Cancel* button appears. Highlighting within lines has a
  time budget and skips very long lines, which are then marked as a whole. If
  the browser cannot start the worker, the page compares on its own and stops
  after 8 seconds on texts that are very hard to compare.
- **Saved settings.** The view and options are kept in `localStorage` under
  `quick-tools:diff`. The texts are not saved, and there is no share link.

Diffs are computed with [jsdiff](https://github.com/kpdecker/jsdiff)
(BSD-3-Clause), the `diff` package on npm.

### Diagram Scratchpad ([`diagram/`](https://ghaliomar.com/quick-tools/diagram/))

For timing diagrams, register layouts, state machines and flowcharts that end
up in a document or on a slide.

- **Languages.** WaveDrom (timing diagrams with `signal`, register and
  bit-field diagrams with `reg`, logic diagrams with `assign`), Graphviz DOT,
  and Mermaid 12 (flowchart, sequence, class, state, ER, Gantt, pie, mindmap,
  timeline, packet, block and the other types in Mermaid 12.4.1). Each
  language keeps its own source. The examples menu has a bus transfer, a
  32-bit control register, a full adder, a UART receiver state machine, a
  sequence diagram and a flowchart.
- **Live preview.** Draws about 0.5 s after typing stops.
  <kbd>Ctrl</kbd>+<kbd>Enter</kbd> (<kbd>⌘</kbd>+<kbd>Enter</kbd> on a Mac)
  draws at once. <kbd>Tab</kbd> inserts two spaces; <kbd>Esc</kbd> and then
  <kbd>Tab</kbd> moves to the next control. The preview fits the panel or
  shows the diagram at 100%.
- **Settings.** WaveDrom skin (default, narrow or low key; a `config.skin` in
  the source wins), Graphviz layout engine (dot, neato, fdp, sfdp, circo,
  twopi, osage, patchwork) and Mermaid theme (default, neutral, forest, base).
- **Errors** show under the preview, with the line number when the library
  gives one, and the last good drawing stays on screen, dimmed. A Graphviz
  layout that takes longer than 10 s is stopped.
- **Export.** SVG keeps the library's size (px for WaveDrom and Mermaid, pt for
  Graphviz) and is always transparent. PNG comes at 1x, 2x or 4x and records
  96, 192 or 384 dpi. PDF is vector, one page the size of the diagram, at
  1 px = 0.75 pt, drawn with the styles the browser works out for the SVG.
  Its labels use the standard PDF fonts (Helvetica, Times or Courier, normal
  or bold), so they can come out slightly wider or narrower than on screen.
  PNG and PDF take a transparent or white background. *Copy SVG* copies the
  SVG source and *Copy PNG* the image. Files are named `diagram.svg` and so
  on, or after the opened file.
- **Files.** Open or drop a `.json` or `.json5` (WaveDrom), `.dot` or `.gv`
  (Graphviz), or `.mmd` or `.mermaid` (Mermaid) file of up to 200 KB.
- **Share link**: `diagram/#lang=dot&z=…`, with the source compressed with
  deflate-raw and written in base64url. A link replaces the saved source of
  its language only.
- **Saved state.** The language, each language's source and the settings are
  kept in `localStorage` under `quick-tools:diagram`.
- **Large Mermaid sources.** Mermaid runs on the page with no time limit, so a
  source near 200 KB can stall the page for a few seconds. A saved Mermaid
  source over 20 KB is therefore not drawn when the page opens; Ctrl+Enter or
  an edit draws it.
- **Dark mode.** The preview uses WaveDrom's dark skin (the narrow and low key
  skins are shown with inverted colors), light lines and text for Graphviz
  unless the source sets colors, and Mermaid's dark theme. Downloads always
  use the light versions.

A share link can carry any source, so the page treats what the libraries draw
as untrusted:

- WaveDrom sources are parsed as JSON5 and never run. WaveDrom's own loader
  evaluates the text as JavaScript; the page does not use it, and a source
  written as a program gets an error.
- Mermaid runs with `securityLevel: 'strict'` and SVG text labels
  (`htmlLabels: false`). A diagram's own settings cannot turn HTML labels back
  on or add CSS or fonts. Layout uses dagre unless a diagram asks for
  `layout: elk`.
- Every SVG goes through DOMPurify and a second check before it is shown or
  saved: no scripts, event attributes, `foreignObject` or images, and links and
  CSS `url()` only to `#ids` inside the drawing. The preview shows that SVG as
  an image.
- The page's Content Security Policy refuses requests to other hosts, so
  nothing in a diagram can load from elsewhere, even while Mermaid draws it in
  the page to measure text.
- Sources that would take the browser seconds or longer get a message
  instead of a drawing: WaveDrom numbers far beyond real diagrams (a period of
  1e308, a register of millions of bits), a WaveDrom lane longer than 20,000
  bricks or more than 120,000 bricks in all, drawings whose `use` elements
  nest more than 32 levels deep, and drawings of more than 1,000,000 elements
  with every `use` counted as a copy of its target. A very busy WaveDrom
  diagram within the brick limits can still reach the element limit.

Drawing uses [WaveDrom](https://wavedrom.com/) 3.11.1 with bit-field,
logidrom, onml, tspan and json5 (all MIT);
[viz.js](https://github.com/mdaines/viz-js) 3.32.0 (MIT), which holds Graphviz
16.1.3 (EPL-2.0) and Expat 2.11.0 (MIT) compiled to WebAssembly and runs in a
web worker; and [Mermaid](https://mermaid.js.org/) 12.4.1 (MIT, with its
dependencies under their own licenses, among them elkjs under EPL-2.0).
[DOMPurify](https://github.com/cure53/DOMPurify) 3.5.2 cleans the SVG, and
[jsPDF](https://github.com/parallax/jsPDF) 4.2.1 with
[svg2pdf.js](https://github.com/yWorks/svg2pdf.js) 2.10.0 writes the PDF.
Everything is bundled; nothing loads from a CDN. The page and WaveDrom load
about 84 KB compressed. Graphviz adds 473 KB on the first graph, Mermaid 183 KB
on the first diagram plus 13 to 50 KB for each further diagram type, and the
PDF writer 148 KB on the first PDF.

### Data Query ([`query/`](https://ghaliomar.com/quick-tools/query/))

For looking into data files with SQL, without a database server.

- **Files.** Open or drop CSV, TSV, JSON (an array of objects, or one object
  per line), NDJSON, Parquet and Excel `.xlsx` files, several at once. Each
  becomes a table named after the file (`sales 2024.csv` becomes
  `sales_2024`), and a workbook gives one table per sheet. Names can be
  edited. `.xls` and `.ods` files are refused with a message.
- **Tables.** The list shows each table's row and column counts and its
  columns with their types. CSV files also have delimiter, header and "read
  every column as text" settings, which override what DuckDB detects. CSV,
  JSON and Parquet files stay where they are and DuckDB reads the parts a
  query needs, so they are not copied into memory. Excel sheets are read with
  read-excel-file and inserted as tables.
- **Queries.** <kbd>Ctrl</kbd>+<kbd>Enter</kbd> (<kbd>⌘</kbd>+<kbd>Enter</kbd>
  on a Mac) runs the SQL. A new file fills in `SELECT * FROM <table> LIMIT
  100` when the editor is empty or still holds the previous such query.
  Statements separated by `;` run in turn, and the last one's result is
  shown: the first 1,000 rows, the total row count and the time taken.
  Values appear as DuckDB prints them, under DuckDB's type names (`HUGEINT`,
  `ENUM(...)`, `TIMESTAMP_NS` and so on). Numbers are right-aligned and NULL is
  in italics. A statement that cannot be read as a subquery, such as `CALL`,
  `PRAGMA`, `EXPLAIN` or `INSERT ... RETURNING`, runs whole and the page prints
  its values.
- **Cancel.** A query that takes longer than a moment gets a busy line with
  *Cancel*. When DuckDB has not stopped 1.5 s later (some functions only check
  at their end), the page starts DuckDB again and registers the opened files
  again; tables made by queries are lost, and a message says so.
- **Export.** *Download* CSV, JSON (an array of objects), NDJSON or Parquet,
  or *Copy as TSV* for pasting into a spreadsheet. Exports hold the whole
  result: DuckDB runs the last statement again and writes it with
  `COPY ... TO`, as a subquery for `DESCRIBE`, `SHOW` and `SUMMARIZE`. Files
  are named after the first table in the query, as in `people-result.csv`.
- **Convert.** The second tab converts between JSON, YAML and TOML, pasted or
  opened from a file, with *Copy* and *Download*. Notes say what cannot carry
  over. TOML has no null (keys holding null are left out, and a null in a list
  is an error) and needs a table at the top. YAML comments and anchors are not
  kept. Dates stay dates between YAML and TOML and become text in JSON;
  fractions of a second keep all their digits, and an impossible date such as
  `2024-02-30` is an error in TOML and stays text in YAML. Large integers stay
  exact. YAML tags with no meaning here (such as `!!python/object`) are dropped
  with a note, and binary values become base64 text.
- **Saved state.** The SQL and the Convert settings are kept in
  `localStorage` under `quick-tools:query`. Files, results and converted text
  are not saved, and there is no share link.

The page loads scripts and data only from this site. Its content security
policy sets `default-src 'self'`, `connect-src 'self'`, `worker-src 'self'
blob:` and `script-src 'self' 'wasm-unsafe-eval'`, and DuckDB's worker starts
from a `blob:` URL so the policy covers it too. A query that names an
`https://` path, or that makes DuckDB try to download an extension (`ATTACH
... (TYPE sqlite)` asks for `sqlite_scanner`), still makes the browser attempt
the request; the policy refuses it and the query fails with a message.
DuckDB's own extension loading is turned off, its settings are locked, and
`INSTALL` and `LOAD` are refused before they reach DuckDB. The json and
parquet readers are DuckDB extensions, so DuckDB's signed builds of both are
kept in [`src/tools/query/extensions/`](src/tools/query/extensions/), with the
download addresses and SHA-256 values in
[`SOURCES.md`](src/tools/query/extensions/SOURCES.md). The site serves them,
and they load when DuckDB starts. DuckDB's memory is limited to 2 GB.

DuckDB-Wasm 1.32.0 (DuckDB 1.4.3, the `eh` build only) loads the first time a
file is opened: about 8.8 MB compressed with the two extensions, cached by the
browser afterwards. It runs in a Web Worker, so the page stays responsive
during long queries. `npm run fixtures:query` writes the test files in
`tests/fixtures/query/`.

## License

This repository is licensed under the GNU Affero General Public License
version 3 ([`LICENSE`](LICENSE)), except for the third-party code below, which
keeps its own license:

| File | What it is | License | License text |
| --- | --- | --- | --- |
| [`src/vendor/qrcodegen/qrcodegen.ts`](src/vendor/qrcodegen/qrcodegen.ts) | Project Nayuki QR Code generator 1.8.0, kept in the repository because there is no official npm package | MIT | file header |
| `assets/pdf*.mjs` and the pdf.js chunks in the build, from npm | pdf.js 6.5.438 ([`pdfjs-dist`](https://github.com/mozilla/pdf.js)), used by the PDF Toolkit and OCR | Apache-2.0 | [`src/tools/pdf/LICENSE-pdfjs.txt`](src/tools/pdf/LICENSE-pdfjs.txt) |
| `assets/writer.worker-*.js` and `assets/searchable.worker-*.js` in the build, from npm | [@cantoo/pdf-lib](https://github.com/cantoo-scribe/pdf-lib) 2.11.1, used by the PDF Toolkit and OCR, with its copies of @pdf-lib/standard-fonts and UPNG.js, and with [fflate](https://github.com/101arrowz/fflate) 0.8.4, [culori](https://github.com/Evercoder/culori) 4.0.2, [node-html-better-parser](https://github.com/Sharcoux/node-html-parser) 1.5.9, [html-entities](https://github.com/mdevils/html-entities) 2.6.2 and [tslib](https://github.com/microsoft/tslib) 2.9.1 | MIT; tslib 0BSD; the standard font metrics come from Adobe's Core 14 AFM files | [`src/tools/pdf/LICENSE-pdf-lib.txt`](src/tools/pdf/LICENSE-pdf-lib.txt) |
| `assets/sign.worker-*.js` in the build, from npm | The same @cantoo/pdf-lib and libraries, with [@cantoo/fontkit](https://github.com/cantoo-scribe/fontkit) 2.0.12, [restructure](https://github.com/foliojs/restructure) 3.0.2, [dfa](https://github.com/foliojs/dfa) 1.2.0, [brotli.js](https://github.com/foliojs/brotli.js) 1.3.3 and [base64-js](https://github.com/beatgammit/base64-js) 1.5.1, used by the PDF Toolkit's Fill & sign | MIT; the Brotli decoder Apache-2.0 | [`src/tools/pdf/LICENSE-pdf-lib.txt`](src/tools/pdf/LICENSE-pdf-lib.txt) |
| `assets/NotoSans_400Regular-*.ttf`, `assets/dancing-script-*.woff2`, `assets/great-vibes-*.woff2` and `assets/caveat-*.woff2` in the build, from npm | Noto Sans Regular ([`@expo-google-fonts/noto-sans`](https://github.com/expo/google-fonts) 0.4.2), Dancing Script, Great Vibes and Caveat ([`@fontsource`](https://fontsource.org) 6.0.1), used by the PDF Toolkit's Fill & sign | OFL-1.1 | [`src/tools/pdf/sign/LICENSE-fonts.txt`](src/tools/pdf/sign/LICENSE-fonts.txt) |
| `assets/worker.min-*.js`, `assets/tesseract-core-*-lstm-*.js` and `.wasm`, and the OCR chunks in the build, from npm | [tesseract.js](https://github.com/naptha/tesseract.js) 7.0.0 and [tesseract.js-core](https://github.com/naptha/tesseract.js-core) 7.0.0 (Tesseract, with Leptonica, libjpeg, libpng, libtiff, libwebp, giflib, zlib and OpenLibm compiled in), with the libraries tesseract.js bundles and [wasm-feature-detect](https://github.com/GoogleChromeLabs/wasm-feature-detect) 1.10.1, used by OCR | Apache-2.0; the compiled-in and bundled libraries under their own permissive licenses | [`src/tools/ocr/LICENSE-tesseract.txt`](src/tools/ocr/LICENSE-tesseract.txt) |
| `ocr/lang/*.traineddata.gz` in the build, from npm | Tesseract language data (tessdata_best, integer version) for English, French and Arabic from `@tesseract.js-data/eng`, `fra` and `ara` 1.0.0, used by OCR | Apache-2.0 | [`src/tools/ocr/LICENSE-tessdata.txt`](src/tools/ocr/LICENSE-tessdata.txt) |
| `assets/mathjax-*.js` in the build, from npm | MathJax 4 ([`@mathjax/src`](https://github.com/mathjax/MathJax-src), [`@mathjax/mathjax-tex-font`](https://www.npmjs.com/package/@mathjax/mathjax-tex-font), [`@mathjax/mathjax-mhchem-font-extension`](https://www.npmjs.com/package/@mathjax/mathjax-mhchem-font-extension)) and [mhchemParser](https://github.com/mhchem/mhchemParser), used by the LaTeX Scratchpad | Apache-2.0 | [`src/tools/latex/LICENSE-mathjax.txt`](src/tools/latex/LICENSE-mathjax.txt) |
| `assets/index-*.js` of the Diagram Scratchpad in the build, from npm | [WaveDrom](https://github.com/wavedrom/wavedrom) 3.11.1 with bit-field, logidrom, onml, tspan and json5 | MIT | [`src/tools/diagram/LICENSE-wavedrom.txt`](src/tools/diagram/LICENSE-wavedrom.txt) |
| `assets/graphviz-worker-*.js` in the build, from npm | [viz.js](https://github.com/mdaines/viz-js) 3.32.0 (`@viz-js/viz`) with Graphviz 16.1.3 and Expat 2.11.0, used by the Diagram Scratchpad | MIT; Graphviz EPL-2.0 | [`src/tools/diagram/LICENSE-graphviz.txt`](src/tools/diagram/LICENSE-graphviz.txt) |
| `assets/mermaid-render-*.js`, `assets/mermaid-parser.core-*.js` and the diagram chunks they load, in the build, from npm | [Mermaid](https://github.com/mermaid-js/mermaid) 12.4.1 and its dependencies, among them elkjs (`assets/elk-*.js`), used by the Diagram Scratchpad | MIT; dependencies under MIT, ISC, BSD-3-Clause, Apache-2.0 and EPL-2.0 (elkjs) | [`src/tools/diagram/LICENSE-mermaid.txt`](src/tools/diagram/LICENSE-mermaid.txt) |
| `assets/jspdf.es.min-*.js` and `assets/svg2pdf.es.min-*.js` in the build, from npm | [jsPDF](https://github.com/parallax/jsPDF) 4.2.1 and [svg2pdf.js](https://github.com/yWorks/svg2pdf.js) 2.10.0 with their dependencies, used by the Diagram Scratchpad | MIT | [`src/tools/diagram/LICENSE-jspdf.txt`](src/tools/diagram/LICENSE-jspdf.txt) |
| The Diagram Scratchpad's `assets/index-*.js` in the build, from npm, also used by its Mermaid chunks | [DOMPurify](https://github.com/cure53/DOMPurify) 3.5.2 | MPL-2.0 or Apache-2.0 | [`src/tools/diagram/LICENSE-dompurify.txt`](src/tools/diagram/LICENSE-dompurify.txt) |
| The Image Toolkit's worker and `assets/*.wasm` codec files in the build, from npm | [jSquash](https://github.com/jamsinclair/jSquash) (`@jsquash/jpeg` 1.6.0, `@jsquash/png` 3.1.1, `@jsquash/oxipng` 2.3.0, `@jsquash/webp` 1.5.0, `@jsquash/avif` 2.1.1, `@jsquash/resize` 2.1.1) with MozJPEG, libwebp, libavif, libaom, OxiPNG and the Rust png and resize crates | Apache-2.0; the codecs BSD, IJG, zlib and MIT | [`src/tools/image/LICENSE-jsquash.txt`](src/tools/image/LICENSE-jsquash.txt) |
| `assets/libheif-*.js` and `assets/libheif-*.wasm` in the build, unmodified from npm | [libheif](https://github.com/strukturag/libheif) 1.23.7 with libde265 1.0.15, as built by [libheif-js](https://github.com/catdad-experiments/libheif-js) 1.23.7, used by the Image Toolkit | LGPL-3.0 | [`src/tools/image/LICENSE-libheif.txt`](src/tools/image/LICENSE-libheif.txt) |
| `assets/lite.esm-*.js` in the build, from npm | [exifr](https://github.com/MikeKovarik/exifr) 7.1.3 (lite build), used by the Image Toolkit | MIT | [`src/tools/image/LICENSE-exifr.txt`](src/tools/image/LICENSE-exifr.txt) |
| `assets/jsdiff-*.js` in the build, from npm | [jsdiff](https://github.com/kpdecker/jsdiff) 10.0.1 (`diff`), used by the Diff Checker | BSD-3-Clause | [`src/tools/diff/LICENSE-jsdiff.txt`](src/tools/diff/LICENSE-jsdiff.txt) |
| `assets/duckdb-*.wasm`, `assets/duckdb-browser-eh.worker-*.js` and `assets/engine-*.js` in the build, from npm | [DuckDB-Wasm](https://github.com/duckdb/duckdb-wasm) 1.32.0 (`@duckdb/duckdb-wasm`, DuckDB 1.4.3), used by the Data Query | MIT, with third-party code under its own licenses | [`src/tools/query/LICENSE-duckdb.txt`](src/tools/query/LICENSE-duckdb.txt), [`src/tools/query/LICENSE-duckdb-third-party.txt`](src/tools/query/LICENSE-duckdb-third-party.txt) |
| `assets/json.duckdb_extension-*.wasm` and `assets/parquet.duckdb_extension-*.wasm` in the build, from [`src/tools/query/extensions/`](src/tools/query/extensions/) | DuckDB 1.4.3 json and parquet extensions (`wasm_eh`), as signed by DuckDB | MIT, with third-party code under its own licenses | [`src/tools/query/LICENSE-duckdb.txt`](src/tools/query/LICENSE-duckdb.txt), [`src/tools/query/LICENSE-duckdb-third-party.txt`](src/tools/query/LICENSE-duckdb-third-party.txt) |
| `assets/recordbatch-*.js` and `assets/engine-*.js` in the build, from npm | [Apache Arrow](https://arrow.apache.org/docs/js/) 17.0.0 (`apache-arrow`) with FlatBuffers and tslib, used by the Data Query | Apache-2.0 (tslib: 0BSD) | [`src/tools/query/LICENSE-arrow.txt`](src/tools/query/LICENSE-arrow.txt) |
| `assets/workbook-*.js` in the build, from npm | [read-excel-file](https://gitlab.com/catamphetamine/read-excel-file) 9.3.32 with fflate, worker-f and the XML parser of saxen, used by the Data Query | MIT | [`src/tools/query/LICENSE-read-excel-file.txt`](src/tools/query/LICENSE-read-excel-file.txt) |
| `assets/convert-*.js` in the build, from npm | [yaml](https://eemeli.org/yaml/) 2.9.1, used by the Data Query | ISC | [`src/tools/query/LICENSE-yaml.txt`](src/tools/query/LICENSE-yaml.txt) |
| `assets/convert-*.js` in the build, from npm | [smol-toml](https://github.com/squirrelchat/smol-toml) 1.9.1, used by the Data Query | BSD-3-Clause | [`src/tools/query/LICENSE-smol-toml.txt`](src/tools/query/LICENSE-smol-toml.txt) |

Each section under Tool details names the libraries that tool uses.

