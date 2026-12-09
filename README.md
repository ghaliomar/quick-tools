# quick-tools

A small collection of browser tools I use often. Each one is a self-contained
HTML page: no build step, no framework and no server, so it works straight from
GitHub Pages or from a file saved to disk.

**Live site:** <https://ghaliomar.com/quick-tools/>

## Tools

| Tool | What it does | Network |
| --- | --- | --- |
| [LaTeX Scratchpad](./latex.html) | Type LaTeX and see it rendered live; copy or download the result as SVG or PNG. | Needs internet (renders through CodeCogs) |
| [Table Converter](./table.html) | Paste cells from a spreadsheet (merged cells included), CSV, Markdown or LaTeX and get a LaTeX, Markdown, HTML, CSV, TSV or JSON table. | Works fully offline |
| [PDF Toolkit](./pdf/) | Merge, split, reorder, rotate and delete PDF pages, or turn images into a PDF, without uploading anything. | Works fully offline |
| [Graph Paper](./graphpaper.html) | 78 printable graph-paper generators (grids, dots, hex, isometric, music staves, Cornell notes, polar, log, and more) exported as PDF, SVG or PNG. | Works fully offline |
| [Barcode Generator](./barcode/) | Code 128, GS1-128, EAN-13, EAN-8, UPC-A, UPC-E (with EAN-2/EAN-5 add-ons), Code 39 and ITF-14 barcodes at print-accurate sizes, exported as SVG, PNG, PDF or EPS, or as sheets of labels. | Works fully offline |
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
  CSV, a Markdown table or a LaTeX table, or open/drop a `.csv`, `.tsv`,
  `.txt`, `.md` or `.tex` file. The format is detected (tab, semicolon, comma,
  pipe, Markdown or LaTeX) and can be set by hand. Quoted cells with line
  breaks, tabs or `""` are handled the way spreadsheets write them; a stray
  quote is kept as text. Short rows are padded with empty cells.
- **Merged cells.** When you paste a table that has merged cells (from a
  spreadsheet or a web page), the page reads the HTML version of the clipboard
  as well as the text, so the merges survive. The HTML is parsed into an inert
  document and only its text is used, laid out the way browsers do (rowspans
  stop at the end of their `<thead>`/`<tbody>`, hidden rows are left out, and
  Excel's text spilling into empty cells isn't a merge). It's only used when
  the paste replaces the whole input in Auto-detect and the clipboard's plain
  text holds exactly the same cells: the same grid, as spreadsheets write it,
  or exactly the text a browser writes for that HTML (cells covered by a merge
  left out, tabs and line breaks where Chrome puts them around empty cells and
  block content such as paragraphs and lists; a caption on its own first
  lines is set aside), and the HTML lays out as a full rectangle. Otherwise
  the text is used and the info line says why. Editing the
  pasted text drops the merges (the info line says so until the next table
  arrives; paste again to get them back). They're kept across reloads.
- **LaTeX input.** `tabular`, `tabular*`, `tabularx`, `longtable` and `array`,
  with or without a `table` float, detected by `\begin{…}` and its `\end{…}`
  (also inside a group such as `{\small …}` or in math such as
  `A = \left(\begin{array}…`), unless it's quoted in a cell of CSV or
  tab-separated data. The column spec sets the
  alignments (`l c r`, `p{…}`, `X`, `S`, `w{…}{…}`, `*{n}{…}`, `|`, `@{…}`);
  `\multicolumn` and `\multirow` become merged cells (text written under a
  `\multirow`, where it expects an empty cell, is kept and ends it); a
  `tabular` or `minipage` nested in a cell stays in that cell; rules and `%`
  comments are ignored; the usual escapes (`\&`, `\_`, `\textbackslash{}`, `~`, …) are
  undone, and other commands are kept as text and listed in the info line. The
  rows above the first `\midrule` (or above an `\hline` that only rules off
  the header) are the header. `longtable`'s repeated head and "continued" foot
  are left out.
- **Guesses from the input** (whether there's a header row; a LaTeX table's
  style, `siunitx`, float, caption and label, so the page's own LaTeX output
  converts back unchanged) apply when a table arrives (pasted, opened, the
  example) and, one by one, when what the input says changes: editing
  `\caption{…}` in the input updates the caption (and when typing or editing
  turns the input into LaTeX, only the options it states are taken).
  Otherwise the checkbox and options are yours, also while an edit briefly
  breaks the LaTeX or when you switch the format and back.
- Up to 16,384 columns (as many as a spreadsheet) and 2 million cells, or 4
  million once short rows are filled out; a merged cell spans at most 1,000
  columns. Bigger tables get a message instead of a
  conversion. A table too big for the browser's storage isn't saved, so a
  reload starts empty rather than with an older table.
- **Preview** of the parsed table (the first 200 rows and 200 columns; the
  output has them all), merged cells included. Columns of numbers
  are right-aligned automatically; the button above each column cycles
  left / center / right.
- **LaTeX.**
  - `booktabs` rules or a full `\hline` grid.
  - Merged cells as `\multicolumn` and `\multirow` (the note lists the
    `multirow` package), with `\cline` / `\cmidrule` instead of full rules
    where a `\multirow` crosses them. Headings spanning columns are centered,
    and a header of several rows gets booktabs-style `\cmidrule(lr)`s under
    its group headings.
  - Special characters (`& % $ # _ { } ~ ^ \ < > |`) are escaped; switch this
    off when cells already contain LaTeX such as `$x^2$`.
  - *Align numbers on the decimal point* turns columns of plain numbers into
    `siunitx` `S` columns with a matching `table-format`, and braces the header
    cells.
  - Optional `table` float with caption and label (while escaping is on, the
    label drops `\ { } % #`, which `\label` can't hold).
  - A row starting with `[` or `*` gets an empty `{}` first, so LaTeX doesn't
    read it as an argument of the `\\` or rule before it.
  - The note under the output lists the packages to load.
- **Markdown** (GitHub style) with alignment colons and padded columns. Pipes
  are escaped and line breaks become `<br>` (text that reads as a `<br>` tag is
  written `\<br>`, so it stays text). Markdown needs a header row, so an
  empty one is added if the table has none.
- **HTML**: a `<table>` with `<thead>`, `colspan` / `rowspan` for merged cells
  (the head grows to include every row its merged cells reach), and inline
  `text-align` for centered or right-aligned columns.
- **CSV** (RFC 4180: CRLF line ends; fields with a comma, quote or line break
  quoted, quotes doubled), **TSV** (quoted the way Excel and Google Sheets
  copy, so it pastes back cleanly) and **JSON** (with a header row, an array of
  objects keyed by column name, empty names becoming `Column N` and repeats
  `name (2)`; keys stay in column order even when they're numbers like `2024`;
  without a header row, an array of arrays; values stay text, so `007` keeps
  its zeros).
- Markdown, CSV, TSV and JSON can't merge cells: a merged cell's text goes in
  its top-left cell and the cells it covered are left empty (JSON keys join
  header rows, e.g. `Group / A`). The note under the output says so.
- **Copy** or **Download** (`table.tex`, `.md`, `.html`, `.csv`, `.tsv`,
  `.json`); both use the generated text, so CSV keeps its CRLF line ends.
  An output over a million characters shows only its beginning in the box,
  which ends with a line saying where it was cut (laying out tens of megabytes
  would freeze the page); Copy, Download, and selecting the whole box and
  copying still give all of it.
- The output tabs work with the arrow keys, and merged headings carry
  `scope="col"` / `"colgroup"` in the preview and the HTML output.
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
  | GS1-128 | GS1 application identifiers, e.g. `(01)…(17)…(10)…` | Logistics labels: GTIN, dates, batch, SSCC |
  | EAN-13 | 12 digits + check digit (+ add-on) | Retail products; books (ISBN) |
  | EAN-8 | 7 digits + check digit | Small retail packages |
  | UPC-A | 11 digits + check digit (+ add-on) | Retail products in the US and Canada |
  | UPC-E | 6 digits + check digit (+ add-on) | Small packages in the US and Canada |
  | Code 39 | Capitals, digits, space, `- . $ / + %` | Older industrial, library and ID systems |
  | ITF-14 | 13 digits + check digit | Outer shipping cartons (GTIN-14) |

- **Check digits** are added when left off, and checked when given; a wrong one
  is reported with a button that puts in the right one. An ISBN-10 typed into
  EAN-13 is converted to its 978 form, and 12 digits that could be a UPC-A
  code get a hint with a button for their EAN-13 form (a leading 0). Code 128 picks the
  shortest mix of its character sets automatically; Code 39 can add a mod 43
  check character and converts a–z to capitals; ITF-14 can draw bearer bars
  (the frame), which always enclose its margins.
- **UPC-E** takes 6 digits, 7 starting with the number system, or all 8; a
  12-digit UPC-A with its zeros in the right places is shortened
  automatically. The check digit comes from the expanded UPC-A, which the page
  shows. Each UPC-A has one standard UPC-E form, and other forms are refused
  with a button for the standard one. Number system 1 ("UPC-E1") works but is
  flagged: GS1 uses UPC-E only with 0, and many scanners can't read 1.
- **Add-ons** (EAN-13, UPC-A, UPC-E): 2 digits (magazine or newspaper issue) or
  5 (book price: first digit 5 = US dollars, 90000 = no suggested price; the
  page spells out a US price). Drawn 9 modules after the main symbol, with its
  digits above shorter bars, as the GS1 specification shows.
- **GS1-128.** Type each application identifier in brackets followed by its
  data; spaces are allowed around the brackets but not inside data. Each AI
  must have the number of digits GS1 assigns to its first two (so `(310)` or
  `(23)` is refused), and each element is checked against its AI: exact length
  for fixed-length data (extra characters are refused, since scanners would read
  them as another AI) or a maximum, digits or the GS1 character set, check
  digits (SSCC, GTIN, GLN and others, with a button that puts in the right
  one), and dates and times (YYMMDD with 00 for a whole month; HHMM and the
  optional MM or MMSS of (8008)). About 400 AIs are known: the common ones, all
  the 31xx–36xx measures (0 to 5 decimals; others are refused) and the 39xx
  amounts. Other AIs in valid ranges are accepted with a note that the page
  can't check their data and scanners may reject them. (02) without (37), or
  (37) without (02) or (8026), gets a reminder. The symbol starts with FNC1, and
  an FNC1 separator follows every variable-length element except the last, as
  the specification requires. The page warns when the data passes GS1-128's
  48-character or 165 mm limits, for the single barcode and on label sheets.
- **Size.** Bar width (the X-dimension) and height in mm, with *Standard size*
  for each format (EAN/UPC: 0.33 mm × 22.85 mm, shown as a percentage between
  the allowed 80% and 200%; ITF-14: 1.016 mm × 32 mm). Blank margins (quiet
  zones) follow each specification, and EAN/UPC digits are laid out the
  standard way, with the guard bars extending into them.
- **Warnings** for low contrast, light bars on dark, colors that red-light
  scanners can't tell apart (red, orange or yellow bars, or a green, blue or
  gray background), missing margins, EAN/UPC, ITF-14 and GS1-128 sizes outside
  the specification, and PNGs too large for some browsers to draw (use SVG or
  PDF then).
- **Exports.** SVG, PDF and EPS are vector and come out at the exact print
  size (SVG sets its width and height in mm). PNG is rendered at 96, 300, 600
  or 1200 dpi with whole pixels per bar, and tagged with its resolution so it
  prints at the right size; the page shows when rounding to whole pixels
  changes the bar width slightly. *Copy image* puts the PNG on the clipboard
  and *Copy value* copies the encoded digits, check digit included.
- **Label sheets.** Paste one value per line (for EAN-13, UPC-A and UPC-E, a 2-
  or 5-digit add-on can follow after a space) and download a PDF of labels for
  the current format, with the size, colors and text settings above. The
  background color is drawn behind each barcode; with a transparent background
  the labels' own paper shows through, so the color warnings assume white paper.
  Presets for Avery L7160, L7163 and L7651 (A4) and 5160 and 5163 (Letter), or a
  custom layout: page, labels across and down, label size, margins and gaps.
  Each barcode is centered on its label; one that's too wide is made smaller,
  but never below the format's minimum bar width (EAN/UPC 0.264 mm, ITF-14
  0.495 mm, GS1-128 0.25 mm, others 0.19 mm), and one that's too tall gets
  shorter bars. The same color and size warnings as for a single barcode apply
  (bars under 0.495 mm on GS1-128 shipping labels, EAN/UPC bars shorter than
  standard). Copies of each value (up to 1,000) and "start at label N" (for a
  partly used sheet) are supported, as are label outlines for a test print. A
  file holds at most 10,000 labels and 1,000 pages; large sheets are built a
  page at a time with a progress count. Lines with errors are listed by line
  number (the first eight, then a count) and either skipped or block the
  download.
- **Remembers** formats, values (and add-ons), sizes, options and the label
  sheet layout in `localStorage` under `quick-tools:barcode`, and the label list
  separately under `quick-tools:barcode:batch`; a list too long for the browser
  to keep is flagged instead of breaking the other settings.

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
