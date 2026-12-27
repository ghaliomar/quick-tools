// Unit tests can read the golden files in tests/golden/, which hold what the legacy pages
// produced, and use their helpers. These check a QR record, the way a port of the QR Code
// Generator would, and how pdfFacts reads flattened check boxes.
import { describe, expect, it } from 'vitest';
import { readGoldenJson } from '../tests/golden/files.ts';
import { pdfFacts, type PdfFacts, type PdfPageFacts } from '../tests/golden/pdf.ts';
import { qrFacts, type QrRecord } from '../tests/golden/qr.ts';

describe('golden files', () => {
  it('read in a unit test', () => {
    const facts = qrFacts(readGoldenJson<QrRecord>('qr/url.json'));
    expect(facts.payload).toBe('https://ghaliomar.com/quick-tools/qr/');
    for (const level of Object.values(facts.levels)) {
      const size = 17 + 4 * (level.version ?? 0);
      expect(level.matrix).toHaveLength(size);
      for (const row of level.matrix ?? []) expect(row).toMatch(new RegExp(`^[01]{${size}}$`));
    }
  });
});

describe('pdfFacts for flattened check boxes', () => {
  const box = [10, 10, 20, 20];
  const page = (forms: PdfPageFacts['forms']): PdfPageFacts => ({
    text: [],
    mediaBox: [0, 0, 100, 100],
    rotation: 0,
    images: [],
    forms,
    annotations: 0,
  });
  // The PDF that was opened: one check box with an /Off and a /Yes look.
  const input: PdfFacts = {
    pageCount: 1,
    pages: [page([])],
    acroForm: true,
    fields: [
      {
        name: 'agree',
        type: 'checkbox',
        value: false,
        widgets: [
          {
            page: 0,
            rect: box,
            state: 'Off',
            appearance: {
              states: ['Off', 'Yes'],
              looks: { Off: 'off-look', Yes: 'yes-look' },
              text: [],
              paths: 2,
              hash: 'off-look',
            },
          },
        ],
      },
    ],
  };
  const marked = (form: { text: number; paths: number; hash: string }) => {
    const pdf: PdfFacts = {
      pageCount: 1,
      pages: [page([{ box, ...form }])],
      acroForm: false,
      fields: [],
    };
    const [facts] = pdfFacts({ download: 'x.pdf', pdf }, input);
    const shown = facts?.pages[0]?.forms[0];
    return shown?.kind === 'box' ? shown.marked : null;
  };

  it('knows the looks of the opened PDF', () => {
    expect(marked({ text: 0, paths: 3, hash: 'yes-look' })).toBe(true);
    expect(marked({ text: 0, paths: 2, hash: 'off-look' })).toBe(false);
  });

  it('counts a new look with a font check mark as marked', () => {
    expect(marked({ text: 1, paths: 2, hash: 'zapf-mark' })).toBe(true);
  });

  it('cannot tell a new path check mark from a new empty box', () => {
    expect(marked({ text: 0, paths: 3, hash: 'own-path-mark' })).toBe('unknown');
    expect(marked({ text: 0, paths: 2, hash: 'own-empty-box' })).toBe('unknown');
  });
});
