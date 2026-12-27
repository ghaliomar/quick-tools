// The exporters against files saved from the QR Code and Barcode pages before
// the move to shared helpers (tests/fixtures/shared/exports.json, frozen).
// tests/shared-exports.spec.ts compares the PNG output, which needs a browser.
import { describe, expect, it } from 'vitest';
import fixtureText from '../../../tests/fixtures/shared/exports.json?raw';
import type { Drawing } from './drawing.ts';
import { drawingEps, type EpsOptions } from './eps.ts';
import { drawingPdf, pdfDocument, pdfPlaced, type DrawingPdfOptions } from './pdf.ts';
import { svgDocument, svgMarkup, type SvgOptions } from './svg.ts';

interface FixtureCase {
  name: string;
  drawing: Drawing;
  svg: { options: SvgOptions; output: string };
  pdf: { options: Omit<DrawingPdfOptions, 'measure'>; widths: number[]; output: string };
  eps: { options: EpsOptions; output: string };
}

interface SheetCase {
  name: string;
  producer: string;
  pages: {
    width: number;
    height: number;
    outline: string;
    labels: { drawing: Drawing; scale: number; x: number; y: number; widths: number[] }[];
  }[];
  output: string;
}

const { cases, sheets } = JSON.parse(fixtureText) as { cases: FixtureCase[]; sheets: SheetCase[] };

/** A measure function that returns the widths recorded in the browser for a drawing's texts. */
function recordedWidths(drawing: Drawing, widths: readonly number[]) {
  const texts = drawing.texts ?? [];
  return (s: string, size: number) => {
    const width = widths[texts.findIndex((t) => t.s === s && t.size === size)];
    if (width === undefined) throw new Error(`No recorded width for ${s}`);
    return width;
  };
}

describe('output matches the legacy pages', () => {
  it('has cases from both pages', () => {
    expect(cases.some((c) => c.name.startsWith('qr-'))).toBe(true);
    expect(cases.some((c) => c.name.startsWith('barcode-'))).toBe(true);
    expect(sheets.length).toBeGreaterThan(0);
  });

  for (const c of cases) {
    describe(c.name, () => {
      it('SVG', () => {
        expect(svgDocument(svgMarkup(c.drawing, c.svg.options))).toBe(c.svg.output);
      });

      it('PDF', () => {
        // Text widths come from the browser that recorded the fixture.
        const measure = recordedWidths(c.drawing, c.pdf.widths);
        expect(drawingPdf(c.drawing, { ...c.pdf.options, measure })).toBe(c.pdf.output);
      });

      it('EPS', () => {
        expect(drawingEps(c.drawing, c.eps.options)).toBe(c.eps.output);
      });
    });
  }

  for (const sheet of sheets) {
    it(`${sheet.name}: label sheet PDF`, () => {
      const pages = sheet.pages.map((p) => ({
        width: p.width,
        height: p.height,
        content:
          p.outline +
          p.labels
            .map((l) =>
              pdfPlaced(l.drawing, {
                scale: l.scale,
                x: l.x,
                y: l.y,
                measure: recordedWidths(l.drawing, l.widths),
              }),
            )
            .join(''),
      }));
      expect(pdfDocument(pages, { producer: sheet.producer, helvetica: true })).toBe(sheet.output);
    });
  }
});
