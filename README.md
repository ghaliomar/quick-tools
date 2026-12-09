# quick-tools

A small collection of browser tools I use often. Each one is a self-contained
HTML page: no build step, no framework and no server, so it works straight from
GitHub Pages or from a file saved to disk.

**Live site:** <https://ghaliomar.com/quick-tools/>

## Tools

| Tool | What it does | Network |
| --- | --- | --- |
| [LaTeX Scratchpad](./latex.html) | Type LaTeX and see it rendered live; copy or download the result as SVG or PNG. | Needs internet (renders through CodeCogs) |
| [Table Converter](./table.html) | Paste cells from a spreadsheet, CSV or Markdown and get a LaTeX, Markdown or HTML table. | Works fully offline |
| [PDF Toolkit](./pdf/) | Merge, split, reorder, rotate and delete PDF pages, or turn images into a PDF, without uploading anything. | Works fully offline |
| [Graph Paper](./graphpaper.html) | 78 printable graph-paper generators (grids, dots, hex, isometric, music staves, Cornell notes, polar, log, and more) exported as PDF, SVG or PNG. | Works fully offline |
| [Barcode Generator](./barcode/) | Code 128, EAN-13, EAN-8, UPC-A, Code 39 and ITF-14 barcodes at print-accurate sizes, exported as SVG, PNG, PDF or EPS. | Works fully offline |
| [QR Code Generator](./qr/) | QR codes for links, text, Wi-Fi, contacts, email, phone and SMS, exported as SVG, PNG, PDF, EPS or text. | Works fully offline |
| [Diff Checker](./diff/) | Compare two texts or files side by side or unified, with changed words highlighted; export a `.patch`. | Works fully offline |

### LaTeX Scratchpad — [`latex.html`](./latex.html)

A scratchpad for checking how an equation looks, or for getting an image of it
to paste into slides, docs or chat.

- **Live preview.** Renders about 0.7 s after you stop typing.
  <kbd>Ctrl/⌘</kbd>+<kbd>Enter</kbd> renders immediately; <kbd>Tab</kbd> inserts
  two spaces.
- **Options.** Size (`normal` through `\Huge`) and an *inline* toggle
  (`\inline`, i.e. text-style rather than display-style math).
- **Export.**
  - *Copy LaTeX*: the source.
  - *Copy image URL*: a CodeCogs SVG link you can embed anywhere that accepts
    an image URL.
  - *Share link*: a link to this page with the equation in the URL
    (`latex.html#tex=…`).
  - *SVG* / *PNG*: downloads; the PNG is 300 dpi.
- **Remembers your work.** The last equation, size and inline setting are saved
  in the browser's `localStorage` under `quick-tools:latex`. A `#tex=` share
  link overrides the saved equation.
- **Errors.** Render problems reported by the API show under the preview. If the
  API rate-limits (HTTP 429), the page waits for the `Retry-After` delay and
  retries on its own.
- **Dark mode.** Follows the system setting; rendered equations are inverted
  to stay readable.

Rendering is done by the
[CodeCogs FxTex API](https://fxeditor.codecogs.com/docs/1-fxtexserver_api.php),
so the equation text is sent to CodeCogs and the page doesn't work offline.

### Table Converter — [`table.html`](./table.html)

For getting a table out of a spreadsheet and into a paper, a README or a web
page without retyping it.

- **Input.** Paste cells copied from Excel, Google Sheets or Numbers, or paste
  CSV or a Markdown table, or open/drop a `.csv`, `.tsv`, `.txt` or `.md` file.
  The format is detected (tab, semicolon, comma, pipe or Markdown) and can be
  set by hand. Quoted cells with line breaks, tabs or `""` are handled the way
  spreadsheets write them; a stray quote is kept as text. Short rows are padded
  with empty cells.
- **Preview** of the parsed table. Columns of numbers are right-aligned
  automatically; the button above each column cycles left / center / right.
- **LaTeX.**
  - `booktabs` rules or a full `\hline` grid.
  - Special characters (`& % $ # _ { } ~ ^ \ < > |`) are escaped; switch this
    off when cells already contain LaTeX such as `$x^2$`.
  - *Align numbers on the decimal point* turns columns of plain numbers into
    `siunitx` `S` columns with a matching `table-format`, and braces the header
    cells.
  - Optional `table` float with caption and label.
  - The note under the output lists the packages to load.
- **Markdown** (GitHub style) with alignment colons and padded columns. Pipes
  are escaped and line breaks become `<br>`. Markdown needs a header row, so an
  empty one is added if the table has none.
- **HTML**: a `<table>` with `<thead>` and inline `text-align` for centered or
  right-aligned columns.
- **Copy** or **Download** (`table.tex`, `table.md`, `table.html`).
- **Remembers your work** (input and settings) in `localStorage` under
  `quick-tools:table`. There's no share link, since tables are often private.

Spreadsheet files (`.xlsx`, `.ods`) can't be opened directly: copy the cells
and paste them. pdfLaTeX handles accented letters, but symbols outside Latin
scripts (CJK, emoji, most Greek) need XeLaTeX or LuaLaTeX.

### PDF Toolkit — [`pdf/`](./pdf/)

Page-level PDF editing that usually means uploading your files somewhere. Here
they stay in the browser.

- **Add** PDFs and images (JPEG, PNG, and anything else the browser can open,
  such as WebP, GIF or HEIC in Safari) with the button or by dropping them
  anywhere on the page. Every page appears as a preview, with a colored dot
  for the file it came from; previews render as they scroll into view, so
  files with hundreds of pages open quickly.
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
- **Fill & sign** (the second tab; `pdf/#sign` opens it directly) works on one
  PDF at a time and saves the whole document, so its pages, links and form
  stay intact.
  - *Forms.* Every field appears as a live input on the page: text (multi-line,
    maximum length, comb and password fields included), check boxes, radio
    buttons, drop-downs (editable ones too) and list boxes (multi-select too).
    Read-only fields are shown locked and required ones marked; a field list
    in the side panel names each field (by its tooltip when it has one), gives
    its page and jumps to it. Choices show their display names and save their
    export values. Text fields get fresh appearances in the field's own font
    when it can show the text (Helvetica otherwise); check boxes and radio
    buttons keep the form's own look (one is drawn from the field's own
    settings when the form has none), and fields sharing a name are all
    updated. Password fields save a fixed row of asterisks, never the password
    or its length. On request the form is flattened into the page (every value
    shown on screen is drawn, hidden fields stay hidden and buttons keep their
    look; fields that hold a digital signature stay real signature fields,
    even invisible ones), and flattened fields leave no old values in the
    file.
    Text the standard PDF fonts can't show (Greek, Chinese, symbols…) is saved
    as a picture of the text in the field, with a note saying so. Forms that also carry an XFA
    (Adobe LiveCycle) version have it removed on saving, so readers show the
    values; dynamic XFA-only forms are recognized and explained, since only
    Adobe software can display them. Saving a PDF that already carries a
    digital signature invalidates it (you're warned), and Adobe Reader
    extensions, which any change breaks, are removed with a note. Scripts in
    the PDF are never run here; the document's own are kept in the saved file,
    and those of form fields go with the fields when the form is flattened
    (signed signature fields are kept as they are).
  - *Signatures.* Draw one with a mouse, pen or finger (smoothed, with undo),
    type your name in a handwriting font from your system, or use an image
    (a paper-white background can be made transparent). Drag it onto a page,
    press *Sign here* on a signature field, or use *Add signature* to place it
    on the page chosen in the toolbar; move it by dragging or with the arrow
    keys, to another page with <kbd>Page Up</kbd> / <kbd>Page Down</kbd>,
    resize it from the corners or with <kbd>+</kbd> / <kbd>−</kbd>
    (proportions kept), and place as many as needed. Form fields under a
    signature or text are flattened so they can't cover it. The page says plainly
    that this is a picture of a signature, not a cryptographic digital
    signature.
  - *Text*, such as a name or today's date in your locale's format, in any
    size and color. It's real text (Helvetica) when the standard fonts can
    show it, and a picture otherwise.
  - Zoom in and out or fit pages to the width; on small screens the toolbar
    stays at the top and pages keep a readable minimum size.
  - Positions are exact on rotated pages, on pages whose visible area
    (CropBox) doesn't start at the corner and on pages whose drawing
    instructions leave the graphics state changed. Nothing typed, drawn or uploaded is
    stored; only the typed-signature style and ink color are remembered, under
    `quick-tools:pdf:sign`.
  - *Limits.* Encrypted PDFs (even ones that open without a password but
    restrict editing) can't be filled in or signed here, because the editing
    library can't save them. The form-field limits listed below apply to
    arranged files, not to Fill & sign, which keeps the form.
- **Remembers** the split and image options in `localStorage` under
  `quick-tools:pdf`. Files are never stored.

Removed pages really are gone. A PDF library copies everything a page refers
to, and plenty can lead from one page to another: links, form buttons, page
actions, comments and their replies, form-field groups, article threads, and
resource lists shared by every page (which name each page's images). So a
deleted page, or its images or form values, could otherwise travel along hidden
inside the saved file. Before copying, each page's resources are cut down to
what its own content uses, and every reference the page can reach that leads to
another page, the page tree, another page's comments or a form-field group is
cut. Internal links are removed as a result; web links are kept. PDFs whose
page structure is damaged (so the previews and the saved file could disagree
about which page is which) are refused.

Keyboard: the page list is one tab stop; arrow keys, <kbd>Home</kbd> and
<kbd>End</kbd> move between pages and <kbd>Space</kbd> selects.

Limits: encrypted PDFs (password-protected, or with editing restrictions) are
refused with an explanation, because their pages can't be copied into a new
file. Bookmarks and links between pages are dropped, and form fields keep their
look and values but can't be filled in the saved file.

How it's built: [pdf.js](https://github.com/mozilla/pdf.js) 6.5.438 (Apache
2.0, full text in [`pdf/LICENSE-pdfjs.txt`](./pdf/LICENSE-pdfjs.txt)) draws the
previews and [pdf-lib](https://github.com/Hopding/pdf-lib) 1.17.1 (MIT) builds
the new files. pdf.js only ships as ES modules, which browsers block on pages
opened from disk, so [`pdf/pdfjs.js`](./pdf/pdfjs.js) and
[`pdf/pdfjs-worker.js`](./pdf/pdfjs-worker.js) are its release files converted
once to plain scripts with esbuild (the worker also wrapped in one function, so
the page can start it as a Web Worker from its own source). Their headers give
the exact commands for updating. [`pdf/pdf-lib.js`](./pdf/pdf-lib.js) is the
unmodified `dist/pdf-lib.min.js`.

### Graph Paper — [`graphpaper.html`](./graphpaper.html)

A copy of Kevin MacLeod's
[Incompetech Graph Paper Generators](https://incompetech.com/graphpaper/)
(version 2.3), kept here so it's always one click away and available offline.

- **Pick a paper type** from the index, or narrow the list with the filter box.
  Each generator has its own settings (spacing, line weights, colors and so on)
  plus a live page preview and a zoomed detail view.
- **Page setup.** Letter, Tabloid, A4 and A3 presets, a *Rotate* button, custom
  width/height in inches or cm, and margins.
- **Export.** *Download PDF*, *Open PDF* (opens it in a tab to print from
  there), *SVG* (for cutting machines and design apps) and *PNG* (300 dpi, for
  tablets and virtual tabletops).
- **Links.** Each generator has its own URL hash (e.g. `graphpaper.html#…`), and
  *Copy Link* captures the exact settings.
- **Remembers your page.** Page size, units, margins and colors are saved in
  `localStorage` under `gpAppPrefs`.
- **Download the entire app** saves a standalone copy of the HTML file that
  works offline.

The file and the PDFs it produces are released under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (public domain).
For newer versions, see the [upstream page](https://incompetech.com/graphpaper/).

### Barcode Generator — [`barcode/`](./barcode/)

One-dimensional barcodes for labels, products and cartons, drawn to each
format's specification so they print at the intended size. The encoders are
written for this page; there's no library.

- **Formats** (tabs), each remembering its own value:

  | Format | Holds | Typical use |
  | --- | --- | --- |
  | Code 128 | Basic ASCII text | Shipping labels, inventory, asset tags |
  | EAN-13 | 12 digits + check digit | Retail products; books (ISBN) |
  | EAN-8 | 7 digits + check digit | Small retail packages |
  | UPC-A | 11 digits + check digit | Retail products in the US and Canada |
  | Code 39 | Capitals, digits, space, `- . $ / + %` | Older industrial, library and ID systems |
  | ITF-14 | 13 digits + check digit | Outer shipping cartons (GTIN-14) |

- **Check digits** are added when left off, and checked when given; a wrong one
  is reported with a button that puts in the right one. An ISBN-10 typed into
  EAN-13 is converted to its 978 form, and 12 digits that could be a UPC-A
  code get a hint with a button for their EAN-13 form (a leading 0). Code 128 picks the
  shortest mix of its character sets automatically; Code 39 can add a mod 43
  check character and converts a–z to capitals; ITF-14 can draw bearer bars
  (the frame), which always enclose its margins.
- **Size.** Bar width (the X-dimension) and height in mm, with *Standard size*
  for each format (EAN/UPC: 0.33 mm × 22.85 mm, shown as a percentage between
  the allowed 80% and 200%; ITF-14: 1.016 mm × 32 mm). Blank margins (quiet
  zones) follow each specification, and EAN/UPC digits are laid out the
  standard way, with the guard bars extending into them.
- **Warnings** for low contrast, light bars on dark, colors that red-light
  scanners can't tell apart (red, orange or yellow bars, or a green, blue or
  gray background), missing margins, EAN/UPC and ITF-14 sizes outside the
  specification, and PNGs too large for some browsers to draw (use SVG or PDF
  then).
- **Exports.** SVG, PDF and EPS are vector and come out at the exact print
  size (SVG sets its width and height in mm). PNG is rendered at 96, 300, 600
  or 1200 dpi with whole pixels per bar, and tagged with its resolution so it
  prints at the right size; the page shows when rounding to whole pixels
  changes the bar width slightly. *Copy image* puts the PNG on the clipboard
  and *Copy value* copies the encoded digits, check digit included.
- **Remembers** formats, values, sizes and options in `localStorage` under
  `quick-tools:barcode`.

### QR Code Generator — [`qr/`](./qr/)

A QR code generator without ads, sign-ups, tracking or expiring links. The code
is generated in the browser, so nothing you type leaves the page.

- **What to encode** (tabs):
  - *Text / URL*: anything, as is.
  - *Wi-Fi*: network name, password, security and hidden network. Phones offer
    to join when they scan it.
  - *Contact*: name, phone, email, organization, job title and website, as a
    vCard 3.0.
  - *Email*, *Phone*, *SMS*: build `mailto:`, `tel:` and `SMSTO:` codes.

  *Encoded text* under the form shows exactly what goes into the code.
- **Options.**
  - *Error correction* L/M/Q/H (default M). If a higher level fits without
    making the code bigger, the encoder uses it, and the info line says so.
  - *Quiet zone* in modules (default 4, the standard).
  - Foreground and background colors, with a transparent-background option.
- **Scan warnings** for low contrast, light-on-dark colors, a quiet zone under
  4 modules, and text too long to fit.
- **Exports.**

  | Export | Details |
  | --- | --- |
  | PNG | Size of 256 to 4096 px. Each module is a whole number of pixels so edges stay sharp, so the actual size is shown next to the setting. |
  | SVG | Vector, one compact path. |
  | Copy image | Puts the PNG on the clipboard. |
  | PDF, EPS | Vector, one page exactly the *Print size* (in, cm or mm, quiet zone included). |
  | Text | Unicode half-block characters for terminals and code blocks, with a version for dark backgrounds. |

  File names come from the content (e.g. `qr-wifi-homenet.png`).
- **Remembers your settings** in `localStorage` under `quick-tools:qr`, except
  the Wi-Fi password, which is never stored.
- **Share link** (Text tab only): `qr/#text=…` opens the page with the text
  filled in. Other tabs have no link, so passwords and contact details don't end
  up in browser history or chat logs.

Encoding uses [Project Nayuki's QR Code generator library](https://www.nayuki.io/page/qr-code-generator-library)
(MIT), stored as [`qr/qrcodegen.js`](./qr/qrcodegen.js). Upstream only ships it
as TypeScript, so this copy is v1.8.0 with the type annotations removed; the
header comment explains the conversion. To update it, convert the new
`qrcodegen.ts` the same way.

### Diff Checker — [`diff/`](./diff/)

Compares two versions of a text, such as code, a config file or a draft,
without uploading either one.

- **Input.** Paste into the *Original* and *Changed* panes, or open or drop a
  file onto each. Dropping two files at once fills both. *Swap* exchanges them.
  The comparison updates as you type.
- **Views.** *Side by side* or *Unified*. Changed lines are paired up and the
  changed words (or characters) within them are highlighted; lines with little
  in common are marked as a whole. Unchanged stretches fold away, keeping 3, 10
  or 25 lines of context (or everything); click a fold to open it.
- **Navigation.** *Previous* / *Next*, or <kbd>p</kbd> / <kbd>n</kbd>. The
  summary counts changes and lines removed and added.
- **Differences you can't see.** Lines are compared regardless of line-ending
  style, and the page then says when the texts also differ in line endings
  (CRLF, LF, CR), a byte order mark, or the line break at the end, or only in
  those. An opened file's name shows its style when it isn't plain LF.
- **Ignore options.** Whitespace (lines that differ only in spaces, tabs or
  indentation), case, and added or removed blank lines.
- **Patch.** *Copy patch* / *Download patch* give a unified diff of the exact
  texts: every difference, even ones the ignore options hide, with an opened
  file's own line endings and byte order mark kept (edits made in the page are
  carried over in the file's style; a file that mixes styles takes its most
  common one when edited). It applies cleanly with
  `patch notes.txt < changes.patch`, and with `git apply` when both sides were
  opened from files with the same name (headers `a/notes.txt` /
  `b/notes.txt`).
- **Large files.** The comparison runs in a background worker, so the page
  stays responsive, with a *Cancel* button if it takes a while. Files of tens
  of thousands of lines with scattered edits compare in well under a second;
  heavily reordered files (a list against its sorted version, say) can take
  several seconds or more. Highlighting inside lines has a time budget and
  skips very long lines, which are then marked as a whole. If the browser
  won't start the worker, the page compares on its own and gives up after 8
  seconds on texts that are very hard to compare.
- **Remembers** the view and options in `localStorage` under
  `quick-tools:diff`. The texts themselves are not saved, and there's no share
  link, since they're often private.

Diffing uses [jsdiff](https://github.com/kpdecker/jsdiff) 9.0.0 (BSD-3-Clause),
stored as [`diff/jsdiff.js`](./diff/jsdiff.js): the library's `dist/diff.js`,
wrapped in one function so its source can also be handed to the worker. The
header comment explains this; to update it, replace the function body with the
new `dist/diff.js`.

## Running locally

Open any `.html` file directly in a browser. Some browser features (clipboard,
`fetch`) behave better over `http://` than `file://`, so a tiny local server is
handy:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000/> for the tool index.

## Adding a tool

1. **Create the page.** Either a single `name.html` at the repo root, or, for
   something that outgrows one file, a directory `name/` with an `index.html`
   (it will be served at `…/quick-tools/name/`).
2. **Keep it self-contained.** CSS and JavaScript go inline. If a library is
   unavoidable, load a pinned version from a CDN. Prefer tools that run fully in
   the browser; if one calls an external API, say so in the page and in the
   table above.
3. **Follow the shared conventions** (see [`latex.html`](./latex.html) for a
   compact example):
   - `<meta name="viewport" …>` so it works on a phone.
   - A short `<title>` and an inline SVG data-URI favicon.
   - In a tool directory, load a library with a plain `<script src="…">`, not
     `type="module"`: browsers block modules on pages opened from disk.
   - Colors as CSS variables on `:root`, with a
     `@media (prefers-color-scheme: dark)` override.
   - Persist state in `localStorage` under a `quick-tools:<tool>` key, wrapped
     in `try/catch` so the page still works when storage is blocked.
   - Put shareable state in the URL hash (`#key=value`) so a link reproduces
     what's on screen.
4. **List it** in two places:
   - [`index.html`](./index.html): copy one of the `<li class="tool">` cards,
     then update its link, icon, text, tags and `data-keywords` (extra words
     the filter box matches on).
   - The table above, with a short section if it has non-obvious features.

## Deployment

GitHub Pages serves the `main` branch from the repository root at
<https://ghaliomar.com/quick-tools/>. Pushing to `main` publishes changes,
usually within a minute. [`index.html`](./index.html) is the landing page: a
card for each tool, with a filter box (<kbd>/</kbd> focuses it, <kbd>Enter</kbd>
opens the first match).

## License

Third-party code in this repository keeps its own license:

| File | What it is | License | License text |
| --- | --- | --- | --- |
| [`graphpaper.html`](./graphpaper.html) | Incompetech Graph Paper Generators 2.3 | CC0 1.0 | [creativecommons.org](https://creativecommons.org/publicdomain/zero/1.0/) |
| [`qr/qrcodegen.js`](./qr/qrcodegen.js) | Project Nayuki QR Code generator 1.8.0 | MIT | file header |
| [`diff/jsdiff.js`](./diff/jsdiff.js) | jsdiff 9.0.0 | BSD-3-Clause | file header |
| [`pdf/pdfjs.js`](./pdf/pdfjs.js), [`pdf/pdfjs-worker.js`](./pdf/pdfjs-worker.js) | pdf.js 6.5.438 | Apache-2.0 | [`pdf/LICENSE-pdfjs.txt`](./pdf/LICENSE-pdfjs.txt) |
| [`pdf/pdf-lib.js`](./pdf/pdf-lib.js) | pdf-lib 1.17.1 | MIT (the libraries it bundles keep their own notices, inside the file) | file header |

The sections above describe how each was converted or wrapped, where it was.
The other tools are my own work; add a `LICENSE` file if you want to set terms
for them.
