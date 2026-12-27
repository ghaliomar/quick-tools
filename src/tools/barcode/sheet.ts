// Label sheets: presets, fitting each barcode onto its label, checking the
// list, and the PDF pages.

import { num, pdfPlaced, type MeasureText, type PdfPage } from '../../shared/export/index.ts';
import { encode } from './encode/index.ts';
import { FORMATS, minX, takesAddon } from './formats.ts';
import { layout, type Layout } from './layout.ts';
import { fmt } from './report.ts';
import { barcodeDrawing, MM } from './output.ts';
import {
  info,
  isRejected,
  warning,
  type Encoded,
  type Encoding,
  type Format,
  type Message,
} from './types.ts';

export type Paper = 'a4' | 'letter';

/** Page sizes in mm. */
export const PAPER: Readonly<Record<Paper, readonly [number, number]>> = {
  a4: [210, 297],
  letter: [215.9, 279.4],
};

/** Label layout in mm. A null number is an empty field. */
export interface SheetGeometry {
  paper: Paper;
  cols: number | null;
  rows: number | null;
  lw: number | null;
  lh: number | null;
  mt: number | null;
  ml: number | null;
  gx: number | null;
  gy: number | null;
}

/** The geometry fields, in the order the old page saved them. */
export const GEOMETRY_KEYS = ['paper', 'cols', 'rows', 'lw', 'lh', 'mt', 'ml', 'gx', 'gy'] as const;

export interface SheetPreset {
  id: string;
  label: string;
  geometry: SheetGeometry & { cols: number; rows: number; lw: number; lh: number };
}

/** Avery's published layouts (mm, rounded to 0.01). */
export const SHEETS: readonly SheetPreset[] = [
  {
    id: 'l7160',
    label: 'Avery L7160 · A4 · 21 labels, 63.5 × 38.1 mm',
    geometry: {
      paper: 'a4',
      cols: 3,
      rows: 7,
      lw: 63.5,
      lh: 38.1,
      mt: 15.15,
      ml: 7.25,
      gx: 2.5,
      gy: 0,
    },
  },
  {
    id: 'l7163',
    label: 'Avery L7163 · A4 · 14 labels, 99.1 × 38.1 mm',
    geometry: {
      paper: 'a4',
      cols: 2,
      rows: 7,
      lw: 99.1,
      lh: 38.1,
      mt: 15.15,
      ml: 4.65,
      gx: 2.5,
      gy: 0,
    },
  },
  {
    id: 'l7651',
    label: 'Avery L7651 · A4 · 65 labels, 38.1 × 21.2 mm',
    geometry: {
      paper: 'a4',
      cols: 5,
      rows: 13,
      lw: 38.1,
      lh: 21.2,
      mt: 10.7,
      ml: 4.75,
      gx: 2.5,
      gy: 0,
    },
  },
  {
    id: 'a5160',
    label: 'Avery 5160 · Letter · 30 labels, 2⅝ × 1 in',
    geometry: {
      paper: 'letter',
      cols: 3,
      rows: 10,
      lw: 66.68,
      lh: 25.4,
      mt: 12.7,
      ml: 4.76,
      gx: 3.18,
      gy: 0,
    },
  },
  {
    id: 'a5163',
    label: 'Avery 5163 · Letter · 10 labels, 4 × 2 in',
    geometry: {
      paper: 'letter',
      cols: 2,
      rows: 5,
      lw: 101.6,
      lh: 50.8,
      mt: 12.7,
      ml: 3.97,
      gx: 4.76,
      gy: 0,
    },
  },
];

export function sheetPreset(id: string): SheetPreset | undefined {
  return SHEETS.find((s) => s.id === id);
}

/** The usual Avery sheet for a browser language: Letter in the US, Canada and Mexico. */
export function defaultSheet(language: string): string {
  return /^en-(US|CA)$|^es-(MX|US)$/i.test(language) ? 'a5160' : 'l7160';
}

/** mm kept clear inside each label's edge. */
export const LABEL_PAD = 1.5;
/** mm: shorter bars are refused rather than printed. */
export const MIN_BAR_H = 5;
export const MAX_COPIES = 1000;
export const MAX_LABELS = 10000;
export const MAX_PAGES = 1000;

export interface LabelOptions {
  showText: boolean;
  bearer: boolean;
}

export interface FittedLabel {
  lay: Layout;
  /** Bar width used, mm. */
  x: number;
  /** Bar height used, mm. */
  barH: number;
  shrunk: boolean;
  shortened: boolean;
}

/**
 * Fits a barcode onto one label: thinner bars if it is too wide (not below the
 * format's minimum), shorter bars if it is too tall.
 */
export function fitLabel(
  format: Format,
  enc: Encoded,
  g: { lw: number; lh: number },
  sz: { x: number; h: number },
  options: LabelOptions,
): FittedLabel | { error: string } {
  let x = sz.x;
  const h = sz.h;
  const availW = g.lw - 2 * LABEL_PAD;
  const availH = g.lh - 2 * LABEL_PAD;
  const opts = (height: number) => ({
    height,
    showText: options.showText,
    quiet: true,
    bearer: options.bearer,
  });
  let lay = layout(format, enc, opts(h / x));
  if (lay.W * x > availW) x = availW / lay.W; // the width in modules does not depend on the height
  if (x < minX(format) - 1e-9) {
    return {
      error:
        'too wide for this label: its bars would have to be ' +
        fmt(x, 3) +
        ' mm, below the ' +
        minX(format) +
        ' mm minimum for ' +
        FORMATS[format].name,
    };
  }
  lay = layout(format, enc, opts(h / x));
  let barH = h;
  let shortened = false;
  if (lay.H * x > availH) {
    const hMod = h / x - (lay.H * x - availH) / x;
    if (hMod * x < MIN_BAR_H) {
      return { error: 'the label is too short: the bars would be under ' + MIN_BAR_H + ' mm tall' };
    }
    lay = layout(format, enc, opts(hMod));
    barH = hMod * x;
    shortened = true;
  }
  return { lay, x, barH, shrunk: x < sz.x - 1e-9, shortened };
}

/**
 * Encodes list lines, keeping results by line so that typing in one line (or
 * changing the layout) does not encode the whole list again. A line is a
 * value, plus an add-on after a space for EAN-13, UPC-A and UPC-E.
 */
export class LineEncoder {
  private cache = new Map<string, Encoding>();

  encode(format: Format, line: string, c39check: boolean): Encoding {
    const key = format + '\u0001' + c39check + '\u0001' + line;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const enc = encodeLine(format, line, c39check);
    if (this.cache.size > 20000) this.cache.clear();
    this.cache.set(key, enc);
    return enc;
  }
}

export function encodeLine(format: Format, line: string, c39check: boolean): Encoding {
  const m = takesAddon(format) ? /^(\S+)\s+(\d+)$/.exec(line) : null;
  const plain = (value: string, addon = '') => encode(format, value, { c39check, addon });
  if (m?.[1] !== undefined && m[2] !== undefined && (m[2].length === 2 || m[2].length === 5)) {
    const enc = plain(m[1], m[2]);
    // Not an add-on after all if the line is a number written with a space ("4006381 33393").
    if (isRejected(enc)) {
      const whole = plain(line);
      if (!isRejected(whole)) return whole;
    }
    return enc;
  }
  const enc = plain(line);
  // "number digits" where the number alone is fine: the digits were meant as an add-on.
  if (isRejected(enc) && m?.[1] !== undefined && m[2] !== undefined && !isRejected(plain(m[1]))) {
    return {
      error:
        'After the number, an add-on is 2 or 5 digits; “' + m[2] + '” has ' + m[2].length + '.',
    };
  }
  return enc;
}

export interface SheetItem extends FittedLabel {
  line: number;
  enc: Encoded;
}

export interface SheetInput {
  format: Format;
  geometry: SheetGeometry;
  /** Bar width and height set for the format, mm. */
  sizes: { x: number; h: number };
  list: string;
  copies: number;
  startAt: number;
  skipBad: boolean;
  showText: boolean;
  bearer: boolean;
  c39check: boolean;
}

export interface CompleteGeometry {
  paper: Paper;
  cols: number;
  rows: number;
  lw: number;
  lh: number;
  mt: number;
  ml: number;
  gx: number;
  gy: number;
}

export interface SheetPlan {
  format: Format;
  g: CompleteGeometry | null;
  items: SheetItem[];
  errors: { line: number; text: string }[];
  copies: number;
  copiesCapped: boolean;
  start: number;
  perPage: number;
  labels: number;
  pages: number;
  geomError?: string;
  limitError?: string;
  /** True until every check has passed. */
  blocked: boolean;
}

function complete(g: SheetGeometry): CompleteGeometry | null {
  const { cols, rows, lw, lh, mt, ml, gx, gy } = g;
  if (cols === null || rows === null || lw === null || lh === null) return null;
  if (mt === null || ml === null || gx === null || gy === null) return null;
  if (!(cols > 0 && rows > 0 && lw > 0 && lh > 0)) return null;
  if (!(mt >= 0 && ml >= 0 && gx >= 0 && gy >= 0)) return null;
  if (cols % 1 || rows % 1) return null;
  return { paper: g.paper, cols, rows, lw, lh, mt, ml, gx, gy };
}

export function planSheet(input: SheetInput, encoder = new LineEncoder()): SheetPlan {
  const { format } = input;
  const copies = Math.min(input.copies, MAX_COPIES);
  const plan: SheetPlan = {
    format,
    g: null,
    items: [],
    errors: [],
    copies,
    copiesCapped: input.copies > MAX_COPIES,
    start: input.startAt,
    perPage: 0,
    labels: 0,
    pages: 0,
    blocked: true,
  };
  const g = complete(input.geometry);
  if (!g) {
    plan.geomError = 'Fill in the label layout: numbers of labels, label size, margins and gaps.';
    return plan;
  }
  plan.g = g;
  const P = PAPER[g.paper];
  if (
    g.ml + g.cols * g.lw + (g.cols - 1) * g.gx > P[0] + 0.5 ||
    g.mt + g.rows * g.lh + (g.rows - 1) * g.gy > P[1] + 0.5
  ) {
    plan.geomError =
      'These labels don’t fit on ' +
      (g.paper === 'a4' ? 'an A4' : 'a Letter') +
      ' page. Check the numbers, size, margins and gaps.';
    return plan;
  }
  plan.perPage = g.cols * g.rows;
  if (plan.start > plan.perPage) {
    plan.geomError = 'The starting label must be on the first sheet (1 to ' + plan.perPage + ').';
    return plan;
  }
  if (input.sizes.x < minX(format) - 1e-9) {
    plan.geomError =
      'The bar width set above (' +
      input.sizes.x +
      ' mm) is thinner than labels of this format allow (' +
      minX(format) +
      ' mm for ' +
      FORMATS[format].name +
      ').';
    return plan;
  }
  const lines = input.list.split('\n');
  let overCap = false;
  for (let i = 0; i < lines.length; i++) {
    let line = (lines[i] ?? '').replace(/\r$/, '');
    if (!line.trim()) continue;
    if (format !== 'code128') line = line.trim();
    const enc = encoder.encode(format, line, input.c39check);
    if (isRejected(enc)) {
      plan.errors.push({ line: i + 1, text: enc.error });
      continue;
    }
    const fit = fitLabel(format, enc, g, input.sizes, input);
    if ('error' in fit) {
      plan.errors.push({ line: i + 1, text: 'Doesn’t fit: ' + fit.error + '.' });
      continue;
    }
    plan.items.push({ line: i + 1, enc, ...fit });
    // Past the cap the sheet is refused anyway, so the rest of a long list is
    // not checked (checking it on every change would make typing slow).
    if (plan.items.length * copies > MAX_LABELS) {
      overCap = i < lines.length - 1;
      break;
    }
  }
  plan.labels = plan.items.length * copies;
  plan.pages = plan.labels ? Math.ceil((plan.start - 1 + plan.labels) / plan.perPage) : 0;
  const limits =
    'one sheet file can have at most ' +
    MAX_LABELS.toLocaleString('en') +
    ' labels and ' +
    MAX_PAGES.toLocaleString('en') +
    ' pages. Split the list into several files.';
  if (overCap) {
    plan.limitError = 'That’s more than ' + MAX_LABELS.toLocaleString('en') + ' labels; ' + limits;
  } else if (plan.labels > MAX_LABELS || plan.pages > MAX_PAGES) {
    plan.limitError =
      'That’s ' +
      plan.labels.toLocaleString('en') +
      ' labels on ' +
      plan.pages.toLocaleString('en') +
      ' pages; ' +
      limits;
  }
  plan.blocked = !!(
    plan.geomError ||
    plan.limitError ||
    !plan.labels ||
    (plan.errors.length && !input.skipBad)
  );
  return plan;
}

function plural(n: number, one: string, many: string): string {
  return n.toLocaleString('en') + ' ' + (n === 1 ? one : many);
}

/** "of them has" or "of them have", with the count first. */
function ofThem(n: number, one: string, many: string): string {
  return n.toLocaleString('en') + ' of them ' + (n === 1 ? one : many);
}

export interface SheetReport {
  messages: Message[];
  /** Short summary for screen readers. */
  status: string;
  /** The list has errors, or the layout or the size limits are not met. */
  invalid: boolean;
}

export interface SheetReportInput {
  /** "Avery L7160", or "custom labels". */
  sheetName: string;
  listEmpty: boolean;
  skipBad: boolean;
  /** Warnings about the colors, shown when the sheet has labels. */
  colorWarnings: readonly Message[];
  /** The list could not be saved in this browser. */
  saveFailed: boolean;
}

export function sheetReport(plan: SheetPlan, r: SheetReportInput): SheetReport {
  const msgs: Message[] = [];
  let status = '';
  if (plan.geomError) {
    msgs.push({ kind: 'error', text: plan.geomError });
    status = plan.geomError;
  } else if (r.listEmpty) {
    msgs.push(
      info(
        'Type or paste values above to make a sheet of ' +
          r.sheetName +
          ' (' +
          plan.perPage.toLocaleString('en') +
          ' per page).',
      ),
    );
  } else {
    if (plan.limitError) msgs.push({ kind: 'error', text: plan.limitError });
    else if (plan.labels) {
      msgs.push(
        info(
          plural(plan.items.length, 'value', 'values') +
            (plan.copies > 1 ? ' × ' + plural(plan.copies, 'copy', 'copies') : '') +
            ' → ' +
            plural(plan.labels, 'label', 'labels') +
            ' on ' +
            plural(plan.pages, 'page', 'pages') +
            ' of ' +
            r.sheetName +
            ' (' +
            plan.perPage.toLocaleString('en') +
            ' per page' +
            (plan.start > 1 ? ', starting at label ' + plan.start.toLocaleString('en') : '') +
            ').',
        ),
      );
    }
    if (plan.copiesCapped) {
      msgs.push(
        warning(
          'Copies are limited to ' + plural(MAX_COPIES, 'copy', 'copies') + ' of each value.',
        ),
      );
    }
    const items = plan.items;
    const shrunk = items.filter((it) => it.shrunk);
    if (shrunk.length) {
      const smallest = Math.min(...shrunk.map((it) => it.x));
      msgs.push(
        info(
          ofThem(shrunk.length, 'was', 'were') +
            ' made smaller to fit the label (bars down to ' +
            fmt(smallest, 3) +
            ' mm).',
        ),
      );
    }
    const shortened = items.filter((it) => it.shortened).length;
    if (shortened) {
      msgs.push(
        info(ofThem(shortened, 'has', 'have') + ' shorter bars than set, to fit the label height.'),
      );
    }
    // The same size warnings as for the single barcode.
    if (plan.format === 'gs1128') {
      const thin = items.filter((it) => it.x < 0.495 - 1e-9).length;
      if (thin) {
        msgs.push(
          warning(
            ofThem(thin, 'has', 'have') +
              ' bars under 0.495 mm, the minimum for shipping labels scanned in warehouses.',
          ),
        );
      }
      const long = items.filter((it) => (it.enc.dataChars ?? 0) > 48).length;
      if (long) {
        msgs.push(
          warning(
            ofThem(long, 'has', 'have') +
              ' more than the 48 data characters GS1-128 allows (AIs and separators included). Split the data over two barcodes.',
          ),
        );
      }
      const wide = items.filter((it) => it.lay.W * it.x > 165).length;
      if (wide) {
        msgs.push(
          warning(
            ofThem(wide, 'is', 'are') +
              ' wider than the 165 mm GS1-128 allows. Use thinner bars or split the data.',
          ),
        );
      }
    }
    const F = FORMATS[plan.format];
    if (F.ean) {
      const low = items.filter((it) => it.barH < F.h * (it.x / 0.33) * 0.8).length;
      if (low) {
        msgs.push(
          warning(
            ofThem(low, 'has', 'have') +
              ' bars shorter than standard for their width; checkout scanners that read at an angle may struggle. A taller label helps.',
          ),
        );
      }
    }
    if (items.length) msgs.push(...r.colorWarnings);
    for (const e of plan.errors.slice(0, 8)) {
      msgs.push({ kind: 'error', text: 'Line ' + e.line + ': ' + e.text });
    }
    if (plan.errors.length > 8) {
      msgs.push({
        kind: 'error',
        text: 'And ' + plural(plan.errors.length - 8, 'more line', 'more lines') + ' with errors.',
      });
    }
    if (plan.errors.length && !r.skipBad) {
      msgs.push(warning('Fix these lines, or tick “Skip lines with errors” to leave them out.'));
    } else if (plan.errors.length) {
      msgs.push(
        warning(
          (plan.errors.length === 1 ? 'That line is' : 'Those lines are') +
            ' left out of the sheet.',
        ),
      );
    }
    status =
      (plan.limitError?.replace(/\.$/, '') ||
        (plan.labels
          ? plural(plan.labels, 'label', 'labels') + ' on ' + plural(plan.pages, 'page', 'pages')
          : 'No labels')) +
      (plan.errors.length
        ? '; ' + plural(plan.errors.length, 'line has an error', 'lines have errors')
        : '') +
      '.';
  }
  if (r.saveFailed) {
    msgs.push(
      warning('This list is too long to keep in this browser, so it won’t be here after a reload.'),
    );
  }
  return {
    messages: msgs,
    status,
    invalid: !!(plan.errors.length || plan.geomError || plan.limitError),
  };
}

/** Grey outlines of every label on a page, drawn before the barcodes. */
export function outlineOps(g: CompleteGeometry): string {
  const Hpt = PAPER[g.paper][1] * MM;
  let ops = '';
  for (let r = 0; r < g.rows; r++) {
    for (let c = 0; c < g.cols; c++) {
      ops +=
        num((g.ml + c * (g.lw + g.gx)) * MM) +
        ' ' +
        num(Hpt - (g.mt + r * (g.lh + g.gy) + g.lh) * MM) +
        ' ' +
        num(g.lw * MM) +
        ' ' +
        num(g.lh * MM) +
        ' re\n';
    }
  }
  return 'q\n0.7 G 0.3 w\n' + ops + 'S\nQ\n';
}

export interface SheetStyle {
  fg: string;
  bg: string | null;
  outlines: boolean;
  measure?: MeasureText;
}

/** One page of the sheet (counted from 0): the outlines, then each barcode centred on its label. */
export function sheetPage(plan: SheetPlan, page: number, style: SheetStyle): PdfPage {
  const g = plan.g;
  if (!g) throw new Error('The sheet has no layout');
  const P = PAPER[g.paper];
  const Wpt = P[0] * MM;
  const Hpt = P[1] * MM;
  const per = plan.perPage;
  let content = style.outlines ? outlineOps(g) : '';
  for (let within = 0; within < per; within++) {
    const k = page * per + within - (plan.start - 1); // index into the sequence of labels
    if (k < 0 || k >= plan.labels) continue;
    const it = plan.items[Math.floor(k / plan.copies)];
    if (!it) continue;
    const col = within % g.cols;
    const row = Math.floor(within / g.cols);
    const L = it.lay;
    const wmm = L.W * it.x;
    const hmm = L.H * it.x;
    const ox = g.ml + col * (g.lw + g.gx) + (g.lw - wmm) / 2;
    const oyTop = g.mt + row * (g.lh + g.gy) + (g.lh - hmm) / 2;
    content += pdfPlaced(barcodeDrawing(L, style.fg, style.bg), {
      scale: it.x * MM,
      x: ox * MM,
      y: Hpt - (oyTop + hmm) * MM,
      measure: style.measure,
    });
  }
  return { width: Wpt, height: Hpt, content };
}

/** The file name of a sheet. */
export function sheetFileName(format: Format): string {
  return 'labels-' + format + '.pdf';
}
