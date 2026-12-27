// The exporters against files saved from the QR Code and Barcode pages before
// the move to shared helpers. tests/shared-exports.spec.ts records the fixture
// and compares the PNG output, which needs a browser.
import { describe, expect, it } from 'vitest';
import fixtureText from '../../../tests/fixtures/shared/exports.json?raw';
import type { Drawing } from './drawing.ts';
import { drawingEps, type EpsOptions } from './eps.ts';
import { drawingPdf, type DrawingPdfOptions } from './pdf.ts';
import { svgDocument, svgMarkup, type SvgOptions } from './svg.ts';

interface FixtureCase {
  name: string;
  drawing: Drawing;
  svg: { options: SvgOptions; output: string };
  pdf: { options: Omit<DrawingPdfOptions, 'measure'>; widths: number[]; output: string };
  eps: { options: EpsOptions; output: string };
}

const { cases } = JSON.parse(fixtureText) as { cases: FixtureCase[] };

describe('output matches the legacy pages', () => {
  it('has cases from both pages', () => {
    expect(cases.some((c) => c.name.startsWith('qr-'))).toBe(true);
    expect(cases.some((c) => c.name.startsWith('barcode-'))).toBe(true);
  });

  for (const c of cases) {
    describe(c.name, () => {
      it('SVG', () => {
        expect(svgDocument(svgMarkup(c.drawing, c.svg.options))).toBe(c.svg.output);
      });

      it('PDF', () => {
        // Text widths come from the browser that recorded the fixture, in the drawing's order.
        const texts = c.drawing.texts ?? [];
        const measure = (s: string, size: number) => {
          const i = texts.findIndex((t) => t.s === s && t.size === size);
          const width = c.pdf.widths[i];
          if (width === undefined) throw new Error(`No recorded width for ${s}`);
          return width;
        };
        expect(drawingPdf(c.drawing, { ...c.pdf.options, measure })).toBe(c.pdf.output);
      });

      it('EPS', () => {
        expect(drawingEps(c.drawing, c.eps.options)).toBe(c.eps.output);
      });
    });
  }
});
