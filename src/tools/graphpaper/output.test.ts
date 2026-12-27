import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import type { MeasureText } from '../../shared/export/drawing';
import { buildSheet } from './geometry';
import { fileName, paperDrawing, paperPdf, paperSvg, pngSize, pngTooBig } from './output';
import { defaultSettings, PAPER_TYPES, type Settings } from './settings';
import type { PageId } from './units';

// Helvetica digits are 0.556 em wide and the minus sign 0.584 em.
const measure: MeasureText = (s, size) => s.length * 0.556 * size;

const settings = (patch: Partial<Settings> = {}): Settings => ({
  ...defaultSettings('en-GB'),
  ...patch,
});

function files(s: Settings) {
  const sheet = buildSheet(s);
  const drawing = paperDrawing(sheet, s);
  return { sheet, drawing };
}

describe('file names', () => {
  it('describe the paper', () => {
    expect(fileName(settings({ type: 'grid' }), 'pdf')).toBe('graph-paper-a4-grid-5mm.pdf');
    expect(fileName(defaultSettings('en-US'), 'svg')).toBe('graph-paper-letter-grid-0.25in.svg');
    expect(fileName({ ...defaultSettings('en-US'), type: 'dots' }, 'svg')).toBe(
      'graph-paper-letter-dots-0.25in.svg',
    );
    expect(fileName(settings({ type: 'polar', page: 'a3' }), 'png')).toBe(
      'graph-paper-a3-polar-300dpi.png',
    );
    expect(fileName(settings({ type: 'lined', orientation: 'landscape' }), 'pdf')).toBe(
      'graph-paper-a4-landscape-lined-college.pdf',
    );
    expect(fileName(settings({ type: 'log', logX: 0 }), 'pdf')).toBe(
      'graph-paper-a4-semilog-0x3.pdf',
    );
    expect(fileName(settings({ page: 'custom', width: 150, height: 220 }), 'svg')).toBe(
      'graph-paper-150x220mm-grid-5mm.svg',
    );
    // A custom page keeps its size; the orientation does not turn it or appear in the name.
    const wide = settings({ page: 'custom', width: 300, height: 200, orientation: 'landscape' });
    expect(fileName(wide, 'pdf')).toBe('graph-paper-300x200mm-grid-5mm.pdf');
    expect(fileName({ ...wide, orientation: 'portrait' }, 'pdf')).toBe(
      'graph-paper-300x200mm-grid-5mm.pdf',
    );
    const sheet = buildSheet({ ...wide, orientation: 'portrait' });
    expect([sheet.width, sheet.height]).toEqual([300, 200]);
  });
});

describe('PDF', () => {
  const sizes: [PageId, string][] = [
    ['letter', '612 792'],
    ['a4', '595.28 841.89'],
    ['a3', '841.89 1190.55'],
    ['tabloid', '792 1224'],
  ];

  it.each(sizes)('has the exact MediaBox for %s', (page, box) => {
    const { sheet, drawing } = files(settings({ page }));
    const pdf = paperPdf(sheet, drawing, 1, measure);
    expect(pdf).toContain(`/MediaBox [0 0 ${box}]`);
  });

  it('turns the MediaBox for landscape and uses custom sizes', () => {
    const land = files(settings({ orientation: 'landscape' }));
    expect(paperPdf(land.sheet, land.drawing, 1, measure)).toContain(
      '/MediaBox [0 0 841.89 595.28]',
    );
    const custom = files(settings({ page: 'custom', width: 50, height: 100 }));
    expect(paperPdf(custom.sheet, custom.drawing, 1, measure)).toContain(
      '/MediaBox [0 0 141.7323 283.4646]',
    );
  });

  it('writes 100 identical pages with one content stream', async () => {
    const { sheet, drawing } = files(settings({ type: 'dots' }));
    const one = paperPdf(sheet, drawing, 1, measure);
    const hundred = paperPdf(sheet, drawing, 100, measure);
    expect(hundred.match(/\nstream\n/g)).toHaveLength(1);
    expect(hundred.length - one.length).toBeLessThan(100 * 150);
    const doc = await PDFDocument.load(new TextEncoder().encode(hundred));
    expect(doc.getPageCount()).toBe(100);
  });

  it('draws lines with real widths and the chosen colors', () => {
    const { sheet, drawing } = files(settings());
    const pdf = paperPdf(sheet, drawing, 1, measure);
    // 0.4 pt and 0.8 pt, in millimetres inside a 72 / 25.4 scale.
    expect(pdf).toContain('0.7843 0.7843 0.7843 RG 0.1411 w');
    expect(pdf).toContain('0.5882 0.5882 0.5882 RG 0.2822 w');
    expect(pdf).not.toMatch(/ 0 w /);
  });

  it('draws dots in the major color', () => {
    const { drawing } = files(settings({ type: 'dots' }));
    expect(drawing.groups).toEqual([
      expect.objectContaining({ type: 'circles', color: '#969696' }),
    ]);
  });

  it('includes Helvetica only when there are numbers', () => {
    const axes = files(settings({ type: 'axes' }));
    expect(paperPdf(axes.sheet, axes.drawing, 1, measure)).toContain('/BaseFont /Helvetica');
    const grid = files(settings());
    expect(paperPdf(grid.sheet, grid.drawing, 1, measure)).not.toContain('/Font');
  });
});

describe('SVG', () => {
  it('has the page size in mm or inches', () => {
    const mm = files(settings());
    expect(paperSvg(mm.drawing, settings())).toMatch(
      /viewBox="0 0 210 297" width="210mm" height="297mm"/,
    );
    const us = defaultSettings('en-US');
    const inch = files(us);
    expect(paperSvg(inch.drawing, us)).toMatch(/width="8.5in" height="11in"/);
  });

  it('writes the background only when one is chosen', () => {
    const plain = files(settings());
    expect(paperSvg(plain.drawing, settings())).not.toContain('<rect');
    const s = settings({ background: '#fffff0' });
    const filled = files(s);
    expect(paperSvg(filled.drawing, s)).toContain(
      '<rect width="210" height="297" fill="#fffff0"/>',
    );
  });
});

describe('PNG size', () => {
  it('is 2480 by 3508 pixels for A4 at 300 dpi', () => {
    expect(pngSize(buildSheet(settings()), 300)).toEqual({ width: 2480, height: 3508 });
  });

  it('is too large for a browser at 600 dpi on a 1,200 mm square', () => {
    const big = buildSheet(
      settings({ page: 'custom', width: 1200, height: 1200, gridSpacing: 20 }),
    );
    expect(pngTooBig(pngSize(big, 600))).toBe(true);
    expect(pngTooBig(pngSize(buildSheet(settings({ page: 'a3' })), 600))).toBe(false);
  });
});

// One reviewed SVG per paper type, on a small page so that the files stay readable.
describe('snapshots', () => {
  const small: Partial<Settings> = {
    page: 'custom',
    width: 100,
    height: 70,
    margin: 5,
    gridSpacing: 10,
    dotSpacing: 10,
    hexSide: 6,
    isoSpacing: 10,
    axesSpacing: 5,
    numberEvery: 2,
    ringSpacing: 8,
    spokeAngle: 30,
    cueWidth: 25,
    summaryHeight: 15,
    staffHeight: 8,
    staffGap: 6,
    logX: 2,
    logY: 1,
  };

  it.each(PAPER_TYPES.map((t) => t.id))('%s', async (type) => {
    const s = settings({ ...small, type });
    const { drawing } = files(s);
    await expect(paperSvg(drawing, s) + '\n').toMatchFileSnapshot(
      `../../../tests/fixtures/graphpaper/${type}.svg`,
    );
  });
});
