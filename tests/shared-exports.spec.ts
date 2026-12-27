// Checks that the exporters in src/shared/export/ write the same files as the
// QR Code and Barcode pages in public/. For each case the legacy page is driven
// through its form and its downloads are saved; the shared exporters, bundled
// and loaded into the same page, then write the same picture with the same
// settings, and the files must match byte for byte.
//
// With UPDATE_SHARED_FIXTURES=1 (`npm run fixtures:shared`) the cases and the
// legacy files are also saved in tests/fixtures/shared/exports.json, which the
// unit tests in src/shared/export/legacy.test.ts compare against. Cases are
// merged into the file by name, so cases whose page is gone stay in it, and
// nothing is written when any test in the run fails. Once a tool is ported and
// its page leaves public/, its cases here are skipped and the fixture remains.

import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { format, resolveConfig } from 'prettier';
import { build, type Rolldown } from 'vite';
import type * as Shared from '../src/shared/export/index.ts';
import type { Drawing } from '../src/shared/export/index.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixturePath = fileURLToPath(new URL('fixtures/shared/exports.json', import.meta.url));
const updating = !!process.env.UPDATE_SHARED_FIXTURES;

test.describe.configure({ mode: 'serial' });

/** One case as stored in the fixture file. */
interface FixtureCase {
  name: string;
  drawing: Drawing;
  svg: { options: Shared.SvgOptions; output: string };
  pdf: {
    options: Omit<Shared.DrawingPdfOptions, 'measure'>;
    /** Width of each of the drawing's texts, as measured in the browser. */
    widths: number[];
    output: string;
  };
  eps: { options: Shared.EpsOptions; output: string };
  png: {
    options: Omit<Shared.PngOptions, 'canvas'>;
    width: number;
    height: number;
    pixelsPerMetre: number | null;
  };
}

/** A label sheet: pages of label outlines and placed barcodes, as stored in the fixture file. */
interface SheetCase {
  name: string;
  producer: string;
  pages: SheetPage[];
  output: string;
}

interface SheetPage {
  width: number;
  height: number;
  /** The page's own drawing before the labels, here the label outlines. */
  outline: string;
  labels: {
    drawing: Drawing;
    scale: number;
    x: number;
    y: number;
    /** Width of each of the drawing's texts, as measured in the browser. */
    widths: number[];
  }[];
}

interface Fixture {
  cases: FixtureCase[];
  sheets: SheetCase[];
}

interface Prepared {
  drawing: Drawing;
  svg: Shared.SvgOptions;
  pdf: Omit<Shared.DrawingPdfOptions, 'measure'>;
  eps: Shared.EpsOptions;
  png: Omit<Shared.PngOptions, 'canvas'>;
}

interface Written {
  svg: string;
  pdf: string;
  eps: string;
  png: number[];
  widths: number[];
}

type SharedGlobal = { SharedExport: typeof Shared };

const recorded: Fixture = { cases: [], sheets: [] };
let failed = false;
let bundle = '';

test.beforeAll(async () => {
  // The exporters as one script that defines window.SharedExport.
  const result = (await build({
    root,
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(new URL('../src/shared/export/index.ts', import.meta.url)),
        name: 'SharedExport',
        formats: ['iife'],
      },
    },
  })) as Rolldown.RolldownOutput[];
  const chunk = result[0]?.output[0];
  if (!chunk || chunk.type !== 'chunk') throw new Error('The exporters did not bundle');
  bundle = chunk.code;
});

test.afterEach(() => {
  const info = test.info();
  if (info.status !== info.expectedStatus) failed = true;
});

/** Replaces entries by name and keeps the others, sorted by name. */
function mergeByName<T extends { name: string }>(old: readonly T[], fresh: readonly T[]): T[] {
  const byName = new Map(old.map((c) => [c.name, c]));
  for (const c of fresh) byName.set(c.name, c);
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

test.afterAll(async () => {
  if (!updating || failed || (!recorded.cases.length && !recorded.sheets.length)) return;
  const old: Partial<Fixture> = existsSync(fixturePath)
    ? (JSON.parse(await readFile(fixturePath, 'utf8')) as Partial<Fixture>)
    : {};
  const merged: Fixture = {
    cases: mergeByName(old.cases ?? [], recorded.cases),
    sheets: mergeByName(old.sheets ?? [], recorded.sheets),
  };
  const options = await resolveConfig(fixturePath);
  await writeFile(
    fixturePath,
    await format(JSON.stringify(merged), { ...options, filepath: fixturePath }),
  );
});

/** Sets form fields by id and lets the page redraw. */
async function setFields(page: Page, values: Record<string, string | boolean>) {
  await page.evaluate((v) => {
    for (const [id, value] of Object.entries(v)) {
      const el = document.getElementById(id) as HTMLInputElement;
      if (typeof value === 'boolean') el.checked = value;
      else el.value = value;
    }
    document.dispatchEvent(new Event('input', { bubbles: true }));
  }, values);
  // The pages redraw on the next animation frame.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
}

/** Clicks an export button and returns the downloaded file. */
async function grab(page: Page, kind: string): Promise<Buffer> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.click(`[data-export="${kind}"]`),
  ]);
  return readFile(await download.path());
}

/** Writes the prepared drawing with the shared exporters, inside the page. */
async function writeShared(page: Page, prepared: Prepared): Promise<Written> {
  await page.addScriptTag({ content: bundle });
  return page.evaluate(async (p) => {
    const S = (globalThis as unknown as SharedGlobal).SharedExport;
    const measure = S.canvasTextMeasure();
    const widths = (p.drawing.texts ?? []).map((t) => measure(t.s, t.size));
    const png = await S.drawingPng(p.drawing, p.png);
    return {
      svg: S.svgDocument(S.svgMarkup(p.drawing, p.svg)),
      pdf: S.drawingPdf(p.drawing, { ...p.pdf, measure }),
      eps: S.drawingEps(p.drawing, p.eps),
      png: Array.from(new Uint8Array(await png.arrayBuffer())),
      widths,
    };
  }, prepared);
}

/** Compares the legacy page's downloads with the shared exporters' files and records the case. */
async function compare(page: Page, name: string, prepared: Prepared) {
  const legacy = {
    svg: (await grab(page, 'svg')).toString('utf8'),
    pdf: (await grab(page, 'pdf')).toString('latin1'),
    eps: (await grab(page, 'eps')).toString('latin1'),
    png: await grab(page, 'png'),
  };
  const shared = await writeShared(page, prepared);
  expect(shared.svg, `${name}: SVG`).toBe(legacy.svg);
  expect(shared.pdf, `${name}: PDF`).toBe(legacy.pdf);
  expect(shared.eps, `${name}: EPS`).toBe(legacy.eps);
  const png = Buffer.from(shared.png);
  const info = pngInfo(legacy.png);
  expect(pngInfo(png), `${name}: PNG size and resolution`).toEqual(info);
  expect(png.equals(legacy.png), `${name}: PNG bytes`).toBe(true);
  recorded.cases.push({
    name,
    drawing: prepared.drawing,
    svg: { options: prepared.svg, output: legacy.svg },
    pdf: { options: prepared.pdf, widths: shared.widths, output: legacy.pdf },
    eps: { options: prepared.eps, output: legacy.eps },
    png: { options: prepared.png, ...info },
  });
}

/** Width, height and pixels per metre of a PNG, read in Node. */
function pngInfo(png: Buffer) {
  let pixelsPerMetre: number | null = null;
  for (let at = 8; at + 12 <= png.length; at += 12 + png.readUInt32BE(at)) {
    if (png.toString('latin1', at + 4, at + 8) === 'pHYs' && png[at + 16] === 1) {
      pixelsPerMetre = png.readUInt32BE(at + 8);
    }
  }
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20), pixelsPerMetre };
}

// ---------- QR Code Generator ----------

interface QrCase {
  name: string;
  text: string;
  ecc: 'L' | 'M' | 'Q' | 'H';
  border: number;
  fg: string;
  bg: string;
  transparent: boolean;
  px: string;
  printsize: string;
  printunit: 'in' | 'cm' | 'mm';
}

const qrCases: QrCase[] = [
  {
    name: 'qr-url',
    text: 'https://ghaliomar.com/quick-tools/',
    ecc: 'M',
    border: 4,
    fg: '#000000',
    bg: '#ffffff',
    transparent: false,
    px: '1024',
    printsize: '2',
    printunit: 'in',
  },
  {
    name: 'qr-transparent',
    text: 'Hello, world',
    ecc: 'H',
    border: 2,
    fg: '#1a2b3c',
    bg: '#ffffff',
    transparent: true,
    px: '256',
    printsize: '5',
    printunit: 'cm',
  },
  {
    name: 'qr-colors-no-border',
    text: 'WIFI:T:WPA;S:Example network;P:correct horse battery staple;;'.repeat(3),
    ecc: 'L',
    border: 0,
    fg: '#336699',
    bg: '#ffeecc',
    transparent: false,
    px: '2048',
    printsize: '37.5',
    printunit: 'mm',
  },
];

test.describe('QR Code Generator exports', () => {
  test.skip(!existsSync(`${root}/public/qr/index.html`), 'The legacy QR page is gone');

  for (const c of qrCases) {
    test(c.name, async ({ page }) => {
      await page.goto('qr/');
      await page.click(`#ecc [data-ecc="${c.ecc}"]`);
      await setFields(page, {
        text: c.text,
        border: String(c.border),
        fg: c.fg,
        bg: c.bg,
        transparent: c.transparent,
        px: c.px,
        printsize: c.printsize,
        printunit: c.printunit,
      });
      const drawing = await page.evaluate((q) => {
        interface QrCode {
          size: number;
          getModule(x: number, y: number): boolean;
        }
        const lib = (
          globalThis as unknown as {
            qrcodegen: {
              QrCode: {
                encodeText(text: string, ecl: unknown): QrCode;
                Ecc: Record<string, unknown>;
              };
            };
          }
        ).qrcodegen.QrCode;
        const ecl = { L: 'LOW', M: 'MEDIUM', Q: 'QUARTILE', H: 'HIGH' }[q.ecc];
        const qr = lib.encodeText(q.text, lib.Ecc[ecl]);
        const rects: [number, number, number, number][] = [];
        for (let y = 0; y < qr.size; y++) {
          let x = 0;
          while (x < qr.size) {
            if (!qr.getModule(x, y)) {
              x++;
              continue;
            }
            const start = x;
            while (x < qr.size && qr.getModule(x, y)) x++;
            rects.push([start + q.border, y + q.border, x - start, 1]);
          }
        }
        const n = qr.size + 2 * q.border;
        return { width: n, height: n, rects, fg: q.fg, bg: q.transparent ? null : q.bg };
      }, c);
      const n = drawing.width;
      const scale = Math.max(1, Math.round(parseInt(c.px, 10) / n));
      const points =
        parseFloat(c.printsize) * { in: 72, cm: 72 / 2.54, mm: 72 / 25.4 }[c.printunit];
      const producer = 'quick-tools QR Code Generator';
      await compare(page, c.name, {
        drawing,
        svg: {
          width: String(n * scale),
          height: String(n * scale),
          crispEdges: 'svg',
          pathSeparator: ',',
        },
        pdf: { producer, scale: points / n, pageWidth: points, pageHeight: points },
        eps: { creator: producer, scale: points / n, pageWidth: points, pageHeight: points },
        png: { scale },
      });
    });
  }
});

// ---------- Barcode Generator ----------

interface BarcodeCase {
  name: string;
  format: string;
  data: string;
  addon?: string;
  xdim: number;
  height: number;
  showText: boolean;
  quiet: boolean;
  bearer?: boolean;
  c39check?: boolean;
  fg: string;
  bg: string;
  transparent: boolean;
  dpi: number;
}

const barcodeCases: BarcodeCase[] = [
  {
    name: 'barcode-code128',
    format: 'code128',
    data: 'ABC-12345 (x)',
    xdim: 0.33,
    height: 15,
    showText: true,
    quiet: true,
    fg: '#000000',
    bg: '#ffffff',
    transparent: false,
    dpi: 300,
  },
  {
    name: 'barcode-ean13-addon',
    format: 'ean13',
    data: '590123412345',
    addon: '12',
    xdim: 0.3,
    height: 22.85,
    showText: true,
    quiet: true,
    fg: '#003366',
    bg: '#ffffff',
    transparent: true,
    dpi: 600,
  },
  {
    name: 'barcode-itf14-no-text',
    format: 'itf14',
    data: '1540014128876',
    xdim: 0.5,
    height: 32,
    showText: false,
    quiet: false,
    bearer: true,
    fg: '#000000',
    bg: '#ffffcc',
    transparent: false,
    dpi: 96,
  },
  {
    name: 'barcode-upca',
    format: 'upca',
    data: '03600029145',
    xdim: 0.33,
    height: 22.85,
    showText: true,
    quiet: true,
    fg: '#000000',
    bg: '#ffffff',
    transparent: false,
    dpi: 300,
  },
  {
    name: 'barcode-upce-addon',
    format: 'upce',
    data: '0425261',
    addon: '52495',
    xdim: 0.4,
    height: 20,
    showText: true,
    quiet: true,
    fg: '#202020',
    bg: '#ffffff',
    transparent: true,
    dpi: 600,
  },
  {
    name: 'barcode-code39-check',
    format: 'code39',
    data: 'CODE-39 $/+%',
    c39check: true,
    xdim: 0.25,
    height: 12,
    showText: true,
    quiet: true,
    fg: '#000000',
    bg: '#f0f0f0',
    transparent: false,
    dpi: 1200,
  },
  {
    name: 'barcode-gs1128',
    format: 'gs1128',
    data: '(01)09501101530003(17)261231(10)ABC123',
    xdim: 0.495,
    height: 25,
    showText: true,
    quiet: true,
    fg: '#000000',
    bg: '#ffffff',
    transparent: false,
    dpi: 300,
  },
];

test.describe('Barcode Generator exports', () => {
  test.skip(!existsSync(`${root}/public/barcode/index.html`), 'The legacy barcode page is gone');

  for (const c of barcodeCases) {
    test(c.name, async ({ page }) => {
      await page.goto('barcode/');
      await page.click(`#tabs [data-format="${c.format}"]`);
      await setFields(page, {
        data: c.data,
        addon: c.addon ?? '',
        xdim: String(c.xdim),
        height: String(c.height),
        showText: c.showText,
        quiet: c.quiet,
        bearer: c.bearer ?? true,
        c39check: c.c39check ?? false,
        fg: c.fg,
        bg: c.bg,
        transparent: c.transparent,
        dpi: String(c.dpi),
      });
      const { drawing, label } = await page.evaluate((b) => {
        interface Layout {
          W: number;
          H: number;
          rects: [number, number, number, number][];
          texts: Drawing['texts'];
        }
        const core = (
          globalThis as unknown as {
            BarcodeCore: {
              FORMATS: Record<string, { name: string }>;
              ADDON_FORMATS: Record<string, boolean>;
              encode(format: string, value: string, opts: object): { value: string };
              layout(format: string, enc: object, opts: object): Layout;
            };
          }
        ).BarcodeCore;
        const value = b.format === 'code128' ? b.data : b.data.trim();
        const addon = core.ADDON_FORMATS[b.format] ? (b.addon ?? '').trim() : '';
        const enc = core.encode(b.format, value, { c39check: b.c39check ?? false, addon });
        const lay = core.layout(b.format, enc, {
          height: b.height / b.xdim,
          showText: b.showText,
          quiet: b.quiet,
          bearer: b.bearer ?? true,
        });
        return {
          drawing: {
            width: lay.W,
            height: lay.H,
            rects: lay.rects,
            texts: lay.texts,
            fg: b.fg,
            bg: b.transparent ? null : b.bg,
          },
          label:
            (core.FORMATS[b.format]?.name ?? '') +
            ' barcode ' +
            // Control characters become spaces in the label, as on the page.
            // eslint-disable-next-line no-control-regex
            enc.value.replace(/[\x00-\x1f\x7f]/g, ' '),
        };
      }, c);
      const mm = (x: number) => String(Math.round(x * c.xdim * 10000) / 10000) + 'mm';
      const scale = (c.xdim / 25.4) * 72;
      const producer = 'quick-tools Barcode Generator';
      await compare(page, c.name, {
        drawing,
        svg: { width: mm(drawing.width), height: mm(drawing.height), label },
        pdf: { producer, helvetica: true, scale },
        eps: { creator: producer, scale },
        png: { scale: Math.max(1, Math.round((c.xdim / 25.4) * c.dpi)), dpi: c.dpi },
      });
    });
  }
});

// ---------- Barcode Generator label sheets ----------

interface SheetInput {
  name: string;
  format: string;
  sheet: string;
  lines: string[];
  copies: number;
  startAt: number;
  xdim: number;
  height: number;
  fg: string;
  bg: string;
}

const sheetCases: SheetInput[] = [
  {
    name: 'sheet-ean13-outlines',
    format: 'ean13',
    sheet: 'l7160',
    lines: ['590123412345', '400638133393', '978030640615'],
    copies: 2,
    startAt: 20,
    xdim: 0.33,
    height: 22.85,
    fg: '#000000',
    bg: '#ffffff',
  },
];

test.describe('Barcode Generator label sheets', () => {
  test.skip(!existsSync(`${root}/public/barcode/index.html`), 'The legacy barcode page is gone');

  for (const c of sheetCases) {
    test(c.name, async ({ page }) => {
      await page.goto('barcode/');
      await page.click(`#tabs [data-format="${c.format}"]`);
      await page.selectOption('#sheet', c.sheet);
      await setFields(page, {
        xdim: String(c.xdim),
        height: String(c.height),
        showText: true,
        quiet: true,
        bearer: true,
        c39check: false,
        fg: c.fg,
        bg: c.bg,
        transparent: false,
        batch: c.lines.join('\n'),
        copies: String(c.copies),
        startAt: String(c.startAt),
        skipBad: true,
        outlines: true,
      });
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.click('#batchPdf'),
      ]);
      const legacy = (await readFile(await download.path())).toString('latin1');
      const producer = 'quick-tools Barcode Generator';

      // The same pages as the barcode page lays them out: an outline for every
      // label, then each barcode centred in its label.
      await page.addScriptTag({ content: bundle });
      const pages = await page.evaluate((b) => {
        interface Layout {
          W: number;
          H: number;
          rects: [number, number, number, number][];
          texts: Drawing['texts'];
        }
        const core = (
          globalThis as unknown as {
            BarcodeCore: {
              encode(format: string, value: string, opts: object): { error?: string };
              layout(format: string, enc: object, opts: object): Layout;
            };
          }
        ).BarcodeCore;
        const S = (globalThis as unknown as SharedGlobal).SharedExport;
        const field = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
        const g = {
          paper: field('paper'),
          cols: parseFloat(field('cols')),
          rows: parseFloat(field('rows')),
          lw: parseFloat(field('lw')),
          lh: parseFloat(field('lh')),
          mt: parseFloat(field('mt')),
          ml: parseFloat(field('ml')),
          gx: parseFloat(field('gx')),
          gy: parseFloat(field('gy')),
        };
        const MM = 72 / 25.4;
        const paper = g.paper === 'letter' ? [215.9, 279.4] : [210, 297];
        const Wpt = (paper[0] ?? 0) * MM;
        const Hpt = (paper[1] ?? 0) * MM;
        const pad = 1.5;
        const items = b.lines.map((line) => {
          const enc = core.encode(b.format, line, { c39check: false, addon: '' });
          if (enc.error) throw new Error(enc.error);
          const lay = core.layout(b.format, enc, {
            height: b.height / b.xdim,
            showText: true,
            quiet: true,
            bearer: true,
          });
          // These cases fit their labels as set, so the page neither shrinks nor shortens them.
          if (lay.W * b.xdim > g.lw - 2 * pad || lay.H * b.xdim > g.lh - 2 * pad) {
            throw new Error(`${line} does not fit its label as set`);
          }
          return lay;
        });
        let outline = '';
        for (let r = 0; r < g.rows; r++) {
          for (let col = 0; col < g.cols; col++) {
            outline +=
              [
                (g.ml + col * (g.lw + g.gx)) * MM,
                Hpt - (g.mt + r * (g.lh + g.gy) + g.lh) * MM,
                g.lw * MM,
                g.lh * MM,
              ]
                .map(S.num)
                .join(' ') + ' re\n';
          }
        }
        outline = 'q\n0.7 G 0.3 w\n' + outline + 'S\nQ\n';
        const per = g.cols * g.rows;
        const labels = items.length * b.copies;
        const pageCount = Math.ceil((b.startAt - 1 + labels) / per);
        const measure = S.canvasTextMeasure();
        const out: SheetPage[] = [];
        for (let p = 0; p < pageCount; p++) {
          const sheetPage: SheetPage = { width: Wpt, height: Hpt, outline, labels: [] };
          for (let within = 0; within < per; within++) {
            const k = p * per + within - (b.startAt - 1);
            const L = k >= 0 && k < labels ? items[Math.floor(k / b.copies)] : undefined;
            if (!L) continue;
            const col = within % g.cols;
            const row = Math.floor(within / g.cols);
            const wmm = L.W * b.xdim;
            const hmm = L.H * b.xdim;
            const ox = g.ml + col * (g.lw + g.gx) + (g.lw - wmm) / 2;
            const oyTop = g.mt + row * (g.lh + g.gy) + (g.lh - hmm) / 2;
            sheetPage.labels.push({
              drawing: {
                width: L.W,
                height: L.H,
                rects: L.rects,
                texts: L.texts,
                fg: b.fg,
                bg: b.bg,
              },
              scale: b.xdim * MM,
              x: ox * MM,
              y: Hpt - (oyTop + hmm) * MM,
              widths: (L.texts ?? []).map((t) => measure(t.s, t.size)),
            });
          }
          out.push(sheetPage);
        }
        return out;
      }, c);
      expect(pages.length, `${c.name}: page count`).toBe(2);

      const shared = await page.evaluate(
        ({ pages, producer }) => {
          const S = (globalThis as unknown as SharedGlobal).SharedExport;
          const measure = S.canvasTextMeasure();
          return S.pdfDocument(
            pages.map((p) => ({
              width: p.width,
              height: p.height,
              content:
                p.outline +
                p.labels
                  .map((l) => S.pdfPlaced(l.drawing, { scale: l.scale, x: l.x, y: l.y, measure }))
                  .join(''),
            })),
            { producer, helvetica: true },
          );
        },
        { pages, producer },
      );
      expect(shared, `${c.name}: PDF`).toBe(legacy);
      recorded.sheets.push({ name: c.name, producer, pages, output: legacy });
    });
  }
});

// ---------- without the legacy pages ----------

test('PNG size and resolution match the recorded legacy files', async ({ page }) => {
  test.skip(updating, 'The fixture is being rewritten');
  const { cases } = JSON.parse(await readFile(fixturePath, 'utf8')) as Fixture;
  expect(cases.length).toBeGreaterThan(0);
  await page.goto('');
  await page.addScriptTag({ content: bundle });
  for (const c of cases) {
    const png = await page.evaluate(async (fixture) => {
      const S = (globalThis as unknown as SharedGlobal).SharedExport;
      const blob = await S.drawingPng(fixture.drawing, fixture.png.options);
      return S.readPngInfo(new Uint8Array(await blob.arrayBuffer()));
    }, c);
    expect(
      { width: png.width, height: png.height, pixelsPerMetre: png.pixelsPerMetre },
      c.name,
    ).toEqual({ width: c.png.width, height: c.png.height, pixelsPerMetre: c.png.pixelsPerMetre });
  }
});
