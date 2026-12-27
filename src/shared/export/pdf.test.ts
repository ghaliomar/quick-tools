import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { psString, type Drawing } from './drawing.ts';
import { drawingPdf, pdfBlob, pdfDocument, pdfDrawingOps, pdfGroupOps, pdfPlaced } from './pdf.ts';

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

/** Two stroke groups, a hairline arc and a circle group, without rectangles. */
const groups: Drawing = {
  width: 10,
  height: 10,
  rects: [],
  fg: '#000000',
  bg: null,
  groups: [
    {
      type: 'stroke',
      color: '#c8c8c8',
      width: 0.25,
      path: [
        ['M', 1, 2],
        ['L', 9, 2],
        ['M', 3, 0],
        ['L', 3, 10],
      ],
    },
    {
      type: 'stroke',
      color: '#ff0000',
      width: 0.5,
      dash: [1, 0.5],
      cap: 'round',
      join: 'bevel',
      path: [['M', 1, 1], ['L', 4, 5], ['L', 7, 1], ['Z']],
    },
    { type: 'stroke', color: '#0000ff', width: 0, path: [['A', 5, 5, 2, 0, 90]] },
    {
      type: 'circles',
      color: '#336699',
      circles: [
        [2, 8, 0.5],
        [3, 8, 0],
      ],
    },
  ],
};

const groupOps =
  '0.7843 0.7843 0.7843 RG 0.25 w 0 J 0 j 4 M [] 0 d\n' +
  '1 8 m\n9 8 l\n3 10 m\n3 0 l\nS\n' +
  '1 0 0 RG 0.5 w 1 J 2 j 4 M [1 0.5] 0 d\n' +
  '1 9 m\n4 5 l\n7 9 l\nh\nS\n' +
  '0 0 1 RG 0 w 0 J 0 j 4 M [] 0 d\n' +
  '7 5 m\n7 3.8954 6.1046 3 5 3 c\nS\n' +
  '0.2 0.4 0.6 rg\n' +
  '2.5 2 m\n' +
  '2.5 1.7239 2.2761 1.5 2 1.5 c\n' +
  '1.7239 1.5 1.5 1.7239 1.5 2 c\n' +
  '1.5 2.2761 1.7239 2.5 2 2.5 c\n' +
  '2.2761 2.5 2.5 2.2761 2.5 2 c\n' +
  'h\nf\n';

describe('pdfDrawingOps with groups', () => {
  it('strokes each group with all its settings, arcs as curves, and fills circles', () => {
    expect(pdfDrawingOps(groups)).toBe(groupOps);
  });

  it('keeps the rectangles first and sets the ink color again before text', () => {
    const ops = pdfDrawingOps(
      {
        ...groups,
        bg: '#ffffff',
        rects: [[0, 0, 1, 1]],
        texts: [{ s: 'x', x: 1, y: 9, size: 1, anchor: 'start' }],
      },
      () => 1,
    );
    expect(ops).toBe(
      '1 1 1 rg\n0 0 10 10 re f\n0 0 0 rg\n0 9 1 1 re\nf\n' +
        groupOps +
        '0 0 0 rg\nBT /F1 1 Tf 1 0 0 1 1 1 Tm (x) Tj ET\n',
    );
  });

  it('writes nothing for groups that draw nothing', () => {
    expect(
      pdfGroupOps({ type: 'stroke', color: '#000000', width: 1, path: [['M', 1, 1], ['Z']] }, 10),
    ).toBe('');
    expect(pdfGroupOps({ type: 'circles', color: '#000000', circles: [] }, 10)).toBe('');
    expect(pdfDrawingOps({ ...groups, groups: [] })).toBe('0 0 0 rg\nf\n');
  });

  it('refuses a negative line width', () => {
    expect(() =>
      pdfGroupOps({ type: 'stroke', color: '#000000', width: -1, path: [['M', 0, 0]] }, 1),
    ).toThrow(RangeError);
  });

  it('makes a file that pdf-lib reads, with the operators in the page content', async () => {
    const pdf = drawingPdf(groups, { producer: 'p', scale: 72 / 25.4 });
    checkStructure(pdf);
    const doc = await PDFDocument.load(new TextEncoder().encode(pdf));
    expect(doc.getPageCount()).toBe(1);
    const page = doc.getPage(0);
    expect(page.getWidth()).toBeCloseTo(28.3465, 4);
    const stream = page.node.Contents();
    expect(stream).toBeInstanceOf(PDFRawStream);
    const content = new TextDecoder().decode((stream as PDFRawStream).getContents());
    expect(content).toBe('q\n2.8346 0 0 2.8346 0 0 cm\n' + groupOps + 'Q\n');
    for (const op of [' m\n', ' l\n', ' c\n', ' w ', ' d\n', ' RG ', ' rg\n', '\nS\n', '\nf\n']) {
      expect(content, op).toContain(op);
    }
  });
});

describe('fill groups, dash offsets and shared content streams', () => {
  it('fills paths and writes the dash offset', () => {
    expect(
      pdfGroupOps(
        {
          type: 'fill',
          color: '#eeeeee',
          path: [['M', 0, 0], ['L', 10, 0], ['L', 10, 1.5], ['L', 0, 1.5], ['Z']],
        },
        10,
      ),
    ).toBe('0.9333 0.9333 0.9333 rg\n0 10 m\n10 10 l\n10 8.5 l\n0 8.5 l\nh\nf\n');
    expect(
      pdfGroupOps(
        {
          type: 'stroke',
          color: '#000000',
          width: 0.25,
          dash: [1, 0.5],
          dashOffset: 2,
          path: [
            ['M', 0, 5],
            ['L', 10, 5],
          ],
        },
        10,
      ),
    ).toBe('0 0 0 RG 0.25 w 0 J 0 j 4 M [1 0.5] 0.5 d\n0 5 m\n10 5 l\nS\n');
    expect(pdfGroupOps({ type: 'fill', color: '#000000', path: [] }, 10)).toBe('');
  });

  it('sets the ink color again for text after a fill group', () => {
    const ops = pdfDrawingOps(
      {
        ...groups,
        groups: [
          {
            type: 'fill',
            color: '#ff0000',
            path: [
              ['M', 0, 0],
              ['L', 1, 0],
              ['L', 1, 1],
            ],
          },
        ],
        texts: [{ s: 'x', x: 1, y: 9, size: 1, anchor: 'start' }],
      },
      () => 1,
    );
    expect(ops).toBe(
      '1 0 0 rg\n0 10 m\n1 10 l\n1 9 l\nf\n0 0 0 rg\nBT /F1 1 Tf 1 0 0 1 1 1 Tm (x) Tj ET\n',
    );
  });

  it('shares one content stream between identical pages when asked', () => {
    const pages = [
      { width: 10, height: 10, content: 'a\n' },
      { width: 10, height: 10, content: 'b\n' },
      { width: 20, height: 10, content: 'a\n' },
    ];
    expect(pdfDocument(pages, { producer: 'p', shareContents: false })).toBe(
      pdfDocument(pages, { producer: 'p' }),
    );
    const pdf = pdfDocument(pages, { producer: 'p', shareContents: true });
    expect(pdf).toContain('/Kids [3 0 R 5 0 R 7 0 R] /Count 3');
    expect(pdf).toContain(
      '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 10 10] /Resources << >> /Contents 4 0 R >>',
    );
    expect(pdf).toContain(
      '7 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 20 10] /Resources << >> /Contents 4 0 R >>',
    );
    expect(pdf.match(/>>\nstream\n/g)).toHaveLength(2);
    expect(checkStructure(pdf)).toBe(9);
  });

  it('keeps 100 identical dot grid pages near the size of one, and pdf-lib reads them', async () => {
    // A4 with 5 mm dots inside 10 mm margins, in millimetres.
    const circles: [number, number, number][] = [];
    for (let x = 10; x <= 200; x += 5) for (let y = 10; y <= 287; y += 5) circles.push([x, y, 0.3]);
    const content = pdfPlaced(
      {
        width: 210,
        height: 297,
        rects: [],
        fg: '#000000',
        bg: null,
        groups: [{ type: 'circles', color: '#969696', circles }],
      },
      { scale: 72 / 25.4 },
    );
    const page = { width: 595.2756, height: 841.8898, content };
    const one = pdfDocument([page], { producer: 'p', shareContents: true });
    const hundred = pdfDocument(
      Array.from({ length: 100 }, () => page),
      {
        producer: 'p',
        shareContents: true,
      },
    );
    const separate = pdfDocument(
      Array.from({ length: 100 }, () => page),
      { producer: 'p' },
    );
    expect(one.length).toBeGreaterThan(100_000);
    expect(hundred.length - one.length).toBeLessThan(99 * 150);
    expect(separate.length).toBeGreaterThan(one.length * 99);
    checkStructure(hundred);
    const doc = await PDFDocument.load(new TextEncoder().encode(hundred));
    expect(doc.getPageCount()).toBe(100);
    const refs = new Set(doc.getPages().map((p) => String(p.node.get(PDFName.of('Contents')))));
    expect([...refs]).toEqual(['4 0 R']);
    const stream = doc.getPage(99).node.Contents() as PDFRawStream;
    expect(new TextDecoder().decode(stream.getContents())).toBe(content);
  });
});
