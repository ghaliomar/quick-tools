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
| [QR Code Generator](./qr/) | QR codes for links, text, Wi-Fi, contacts, email, phone and SMS, exported as SVG, PNG, PDF, EPS or text. | Works fully offline |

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
  to reorder, rotate, delete, or move the selection to the start or end. Each
  page also has its own rotate and delete buttons. *Undo*
  (<kbd>Ctrl/⌘+Z</kbd>) steps back through every change; removing a file's
  chip removes its pages.
- **Save** everything as one PDF, or only the selected pages.
- **Split** into one file per page, every N pages, or ranges such as
  `1-3, 4, 5-` (page numbers follow the order on screen), downloaded as a ZIP.
- **Images** become pages on A4 or US Letter (picked from the browser's
  language, and changeable) or at the image's own size, with an optional 1 cm
  margin, turned to landscape when wider than tall. Phone photos are turned
  upright using their EXIF orientation, which PDFs would otherwise ignore.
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
look and values but can't be filled in the saved file. Drag-to-reorder needs a mouse; on touch
screens, use the selection and the move buttons.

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

The graph paper generator is CC0, and `qr/qrcodegen.js` is MIT (see above;
its license text is in the file header). The other tools are my own work;
add a `LICENSE` file if you want to set terms for them.
