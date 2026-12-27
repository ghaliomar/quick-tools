// The port's files against the files the page wrote before the port, kept in
// tests/fixtures/shared/exports.json: every barcode case and the label sheet.
import { describe, expect, it } from 'vitest';
import fixtureText from '../../../tests/fixtures/shared/exports.json?raw';
import type { Drawing, MeasureText } from '../../shared/export/index.ts';
import { pdfDocument } from '../../shared/export/index.ts';
import { encode } from './encode/index.ts';
import { takesAddon } from './formats.ts';
import { layout } from './layout.ts';
import { epsFile, pdfFile, pngOptions, PRODUCER, svgFile, type Barcode } from './output.ts';
import { planSheet, sheetPage, type SheetGeometry } from './sheet.ts';
import { isRejected, type Format } from './types.ts';

interface FixtureCase {
  name: string;
  drawing: Drawing;
  svg: { output: string };
  pdf: { widths: number[]; output: string };
  eps: { output: string };
  png: { options: { scale: number; dpi: number } };
}

interface SheetFixture {
  name: string;
  pages: { labels: { drawing: Drawing; widths: number[] }[] }[];
  output: string;
}

const fixture = JSON.parse(fixtureText) as { cases: FixtureCase[]; sheets: SheetFixture[] };

/** The settings tests/shared-exports.spec.ts used for each barcode case. */
const cases: {
  name: string;
  format: Format;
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
}[] = [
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

/** Text widths as the browser that recorded the fixture measured them. */
function recorded(drawing: Drawing, widths: readonly number[]): MeasureText {
  const texts = drawing.texts ?? [];
  return (s, size) => {
    const w = widths[texts.findIndex((t) => t.s === s && t.size === size)];
    if (w === undefined) throw new Error(`No recorded width for ${s}`);
    return w;
  };
}

describe('files match the page before the port', () => {
  for (const c of cases) {
    describe(c.name, () => {
      const f = fixture.cases.find((x) => x.name === c.name);
      if (!f) throw new Error(`${c.name} is not in the fixture`);
      const value = c.format === 'code128' ? c.data : c.data.trim();
      const enc = encode(c.format, value, {
        c39check: !!c.c39check,
        addon: takesAddon(c.format) ? (c.addon ?? '') : '',
      });
      if (isRejected(enc)) throw new Error(enc.error);
      const lay = layout(c.format, enc, {
        height: c.height / c.xdim,
        showText: c.showText,
        quiet: c.quiet,
        bearer: c.bearer ?? true,
      });
      const b: Barcode = {
        format: c.format,
        enc,
        lay,
        x: c.xdim,
        fg: c.fg,
        bg: c.transparent ? null : c.bg,
      };

      it('draws the same picture', () => {
        expect(
          JSON.parse(
            JSON.stringify({
              width: lay.W,
              height: lay.H,
              rects: lay.rects,
              texts: lay.texts,
              fg: b.fg,
              bg: b.bg,
            }),
          ),
        ).toEqual(f.drawing);
      });
      it('SVG', () => expect(svgFile(b)).toBe(f.svg.output));
      it('PDF', () => expect(pdfFile(b, recorded(f.drawing, f.pdf.widths))).toBe(f.pdf.output));
      it('EPS', () => expect(epsFile(b)).toBe(f.eps.output));
      it('PNG options', () => expect(pngOptions(c.xdim, c.dpi)).toEqual(f.png.options));
    });
  }

  it('label sheet: two pages, outlines, copies and a starting label', () => {
    const f = fixture.sheets.find((s) => s.name === 'sheet-ean13-outlines');
    if (!f) throw new Error('The sheet case is not in the fixture');
    const geometry: SheetGeometry = {
      paper: 'a4',
      cols: 3,
      rows: 7,
      lw: 63.5,
      lh: 38.1,
      mt: 15.15,
      ml: 7.25,
      gx: 2.5,
      gy: 0,
    };
    const plan = planSheet({
      format: 'ean13',
      geometry,
      sizes: { x: 0.33, h: 22.85 },
      list: ['590123412345', '400638133393', '978030640615'].join('\n'),
      copies: 2,
      startAt: 20,
      skipBad: true,
      showText: true,
      bearer: true,
      c39check: false,
    });
    expect(plan.blocked).toBe(false);
    expect(plan.pages).toBe(2);
    const pages = Array.from({ length: plan.pages }, (_, p) => {
      const labels = f.pages[p]?.labels ?? [];
      const measure: MeasureText = (s, size) => {
        for (const l of labels) {
          const i = (l.drawing.texts ?? []).findIndex((t) => t.s === s && t.size === size);
          const w = l.widths[i];
          if (i >= 0 && w !== undefined) return w;
        }
        throw new Error(`No recorded width for ${s}`);
      };
      return sheetPage(plan, p, { fg: '#000000', bg: '#ffffff', outlines: true, measure });
    });
    expect(pdfDocument(pages, { producer: PRODUCER, helvetica: true })).toBe(f.output);
  });
});
