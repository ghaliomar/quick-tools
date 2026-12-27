import { describe, expect, it } from 'vitest';
import { psString, type Drawing } from './drawing.ts';
import { drawingPdf, pdfBlob, pdfDocument, pdfDrawingOps, pdfPlaced } from './pdf.ts';

const drawing: Drawing = {
  width: 4,
  height: 2,
  rects: [
    [0, 0, 1, 2],
    [2.5, 0.25, 0.5, 1.5],
  ],
  fg: '#000000',
  bg: '#ffffff',
};

/** Checks the cross-reference table, the startxref offset and every stream length. */
function checkStructure(pdf: string) {
  const xref = pdf.lastIndexOf('xref\n0 ');
  expect(pdf.slice(pdf.lastIndexOf('startxref\n') + 10).split('\n')[0]).toBe(String(xref));
  const lines = pdf.slice(xref).split('\n');
  const count = Number(lines[1]?.split(' ')[1]);
  expect(lines[2]).toBe('0000000000 65535 f ');
  for (let i = 1; i < count; i++) {
    const offset = Number(lines[2 + i]?.slice(0, 10));
    expect(pdf.startsWith(`${i} 0 obj\n`, offset), `object ${i}`).toBe(true);
  }
  for (const m of pdf.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) {
    const start = m.index + m[0].length;
    expect(pdf.slice(start + Number(m[1]), start + Number(m[1]) + 9)).toBe('endstream');
  }
  return count;
}

describe('pdfDrawingOps', () => {
  it('flips y and fills every rectangle at once', () => {
    expect(pdfDrawingOps(drawing)).toBe(
      '1 1 1 rg\n0 0 4 2 re f\n0 0 0 rg\n0 0 1 2 re\n2.5 0.25 0.5 1.5 re\nf\n',
    );
  });

  it('leaves out the background when there is none', () => {
    expect(pdfDrawingOps({ ...drawing, bg: null })).toBe(
      '0 0 0 rg\n0 0 1 2 re\n2.5 0.25 0.5 1.5 re\nf\n',
    );
  });

  it('places text by its anchor with the measured width', () => {
    const ops = pdfDrawingOps(
      {
        ...drawing,
        bg: null,
        rects: [],
        texts: [
          { s: 'a(b)', x: 2, y: 1.5, size: 0.5, anchor: 'start' },
          { s: 'mid', x: 2, y: 1.5, size: 0.5, anchor: 'middle' },
          { s: 'end\\', x: 2, y: 1.5, size: 0.5, anchor: 'end' },
        ],
      },
      () => 1,
    );
    expect(ops).toBe(
      '0 0 0 rg\nf\n' +
        'BT /F1 0.5 Tf 1 0 0 1 2 0.5 Tm (a\\(b\\)) Tj ET\n' +
        'BT /F1 0.5 Tf 1 0 0 1 1.5 0.5 Tm (mid) Tj ET\n' +
        'BT /F1 0.5 Tf 1 0 0 1 1 0.5 Tm (end\\\\) Tj ET\n',
    );
  });

  it('passes the text and size to the measure function', () => {
    const calls: [string, number][] = [];
    pdfDrawingOps(
      { ...drawing, texts: [{ s: 'x', x: 0, y: 0, size: 3, anchor: 'middle' }] },
      (s, size) => {
        calls.push([s, size]);
        return 0;
      },
    );
    expect(calls).toEqual([['x', 3]]);
  });
});

describe('psString', () => {
  it('escapes backslashes and parentheses, and writes non-ASCII as ?', () => {
    expect(psString('a\\b(c)')).toBe('(a\\\\b\\(c\\))');
    expect(psString('é€😀')).toBe('(???)');
  });
});

describe('pdfPlaced', () => {
  it('wraps the operators in q, cm and Q', () => {
    expect(
      pdfPlaced({ ...drawing, rects: [], bg: null }, { scale: 2.5, x: 10, y: 20.123456 }),
    ).toBe('q\n2.5 0 0 2.5 10 20.1235 cm\n0 0 0 rg\nf\nQ\n');
    expect(pdfPlaced({ ...drawing, rects: [], bg: null }, { scale: 1 })).toBe(
      'q\n1 0 0 1 0 0 cm\n0 0 0 rg\nf\nQ\n',
    );
  });
});

describe('pdfDocument', () => {
  it('puts the document information last without Helvetica', () => {
    const pdf = pdfDocument([{ width: 100, height: 50, content: 'x\n' }], { producer: 'test (1)' });
    expect(pdf.startsWith('%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')).toBe(
      true,
    );
    expect(pdf).toContain('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    expect(pdf).toContain(
      '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 50] /Resources << >> /Contents 4 0 R >>',
    );
    expect(pdf).toContain('4 0 obj\n<< /Length 2 >>\nstream\nx\nendstream\nendobj');
    expect(pdf).toContain('5 0 obj\n<< /Producer (test \\(1\\)) >>');
    expect(pdf).toContain('/Size 6 /Root 1 0 R /Info 5 0 R');
    expect(pdf.endsWith('%%EOF\n')).toBe(true);
    expect(checkStructure(pdf)).toBe(6);
  });

  it('puts Helvetica and the document information before the pages', () => {
    const pages = [
      { width: 595.2756, height: 841.8898, content: 'a\n' },
      { width: 595.2756, height: 841.8898, content: 'bb\n' },
    ];
    const pdf = pdfDocument(pages, { producer: 'p', helvetica: true });
    expect(pdf).toContain(
      '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    );
    expect(pdf).toContain('4 0 obj\n<< /Producer (p) >>');
    expect(pdf).toContain('/Kids [5 0 R 7 0 R] /Count 2');
    expect(pdf).toContain('/Resources << /Font << /F1 3 0 R >> >> /Contents 8 0 R >>');
    expect(pdf).toContain('/Size 9 /Root 1 0 R /Info 4 0 R');
    expect(checkStructure(pdf)).toBe(9);
  });

  it('refuses a page that uses /F1 without helvetica', () => {
    const content = 'BT /F1 9 Tf (x) Tj ET\n';
    expect(() => pdfDocument([{ width: 1, height: 1, content }], { producer: 'p' })).toThrow('/F1');
    expect(() =>
      pdfDocument([{ width: 1, height: 1, content }], { producer: 'p', helvetica: true }),
    ).not.toThrow();
  });

  it('writes a document without pages', () => {
    const pdf = pdfDocument([], { producer: 'p' });
    expect(pdf).toContain('/Kids [] /Count 0');
    checkStructure(pdf);
  });

  it('refuses content that is not ASCII', () => {
    expect(() => pdfDocument([{ width: 1, height: 1, content: 'é' }], { producer: 'p' })).toThrow(
      RangeError,
    );
  });

  it('keeps offsets right for a large document', () => {
    const content = '0 0 1 1 re\n'.repeat(200_000);
    const pdf = pdfDocument(
      Array.from({ length: 5 }, () => ({ width: 10, height: 10, content })),
      { producer: 'p', helvetica: true },
    );
    expect(checkStructure(pdf)).toBe(15);
  });
});

describe('drawingPdf', () => {
  it('sizes the page from the drawing and scale, or as given', () => {
    const pdf = drawingPdf(drawing, { producer: 'p', scale: 10 });
    expect(pdf).toContain('/MediaBox [0 0 40 20]');
    expect(pdf).toContain('stream\nq\n10 0 0 10 0 0 cm\n1 1 1 rg\n');
    checkStructure(pdf);
    const fixed = drawingPdf(drawing, { producer: 'p', scale: 10, pageWidth: 144, pageHeight: 72 });
    expect(fixed).toContain('/MediaBox [0 0 144 72]');
  });

  it('includes Helvetica when the drawing has text, unless told otherwise', () => {
    const font = '/BaseFont /Helvetica';
    const text = { s: 'x', x: 0, y: 1, size: 1, anchor: 'start' } as const;
    expect(drawingPdf(drawing, { producer: 'p', scale: 1 })).not.toContain(font);
    expect(drawingPdf({ ...drawing, texts: [] }, { producer: 'p', scale: 1 })).not.toContain(font);
    expect(
      drawingPdf({ ...drawing, texts: [text] }, { producer: 'p', scale: 1, measure: () => 1 }),
    ).toContain(font);
    expect(drawingPdf(drawing, { producer: 'p', scale: 1, helvetica: true })).toContain(font);
    expect(() =>
      drawingPdf(
        { ...drawing, texts: [text] },
        { producer: 'p', scale: 1, measure: () => 1, helvetica: false },
      ),
    ).toThrow('/F1');
  });

  it('becomes a blob with the PDF type', async () => {
    const pdf = drawingPdf(drawing, { producer: 'p', scale: 1 });
    const blob = pdfBlob(pdf);
    expect(blob.type).toBe('application/pdf');
    expect(blob.size).toBe(pdf.length);
    expect(await blob.text()).toBe(pdf);
  });
});
