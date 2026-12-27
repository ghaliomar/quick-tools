import { describe, expect, it } from 'vitest';
import { encode } from './encode/index.ts';
import {
  defaultSheet,
  LABEL_PAD,
  SHEETS,
  encodeLine,
  fitLabel,
  LineEncoder,
  MAX_COPIES,
  outlineOps,
  planSheet,
  sheetPage,
  sheetPreset,
  sheetReport,
  type SheetInput,
} from './sheet.ts';
import { isRejected, type Encoded } from './types.ts';

const l7160 = {
  ...(sheetPreset('l7160')?.geometry ?? {
    paper: 'a4' as const,
    cols: 3,
    rows: 7,
    lw: 63.5,
    lh: 38.1,
    mt: 15.15,
    ml: 7.25,
    gx: 2.5,
    gy: 0,
  }),
};

function input(patch: Partial<SheetInput> = {}): SheetInput {
  return {
    format: 'ean13',
    geometry: l7160,
    sizes: { x: 0.33, h: 22.85 },
    list: '590123412345\n400638133393',
    copies: 1,
    startAt: 1,
    skipBad: true,
    showText: true,
    bearer: true,
    c39check: false,
    ...patch,
  };
}

const report = (plan: ReturnType<typeof planSheet>, skipBad = true) =>
  sheetReport(plan, {
    sheetName: 'Avery L7160',
    listEmpty: false,
    skipBad,
    colorWarnings: [],
    saveFailed: false,
  });

describe('presets', () => {
  it('match the published Avery layouts', () => {
    // mm: paper, across, down, label width and height, top and left margin, gaps.
    const avery = {
      l7160: ['a4', 3, 7, 63.5, 38.1, 15.15, 7.25, 2.5, 0],
      l7163: ['a4', 2, 7, 99.1, 38.1, 15.15, 4.65, 2.5, 0],
      l7651: ['a4', 5, 13, 38.1, 21.2, 10.7, 4.75, 2.5, 0],
      a5160: ['letter', 3, 10, 66.68, 25.4, 12.7, 4.76, 3.18, 0],
      a5163: ['letter', 2, 5, 101.6, 50.8, 12.7, 3.97, 4.76, 0],
    };
    expect(
      Object.fromEntries(
        SHEETS.map((s) => {
          const g = s.geometry;
          return [s.id, [g.paper, g.cols, g.rows, g.lw, g.lh, g.mt, g.ml, g.gx, g.gy]];
        }),
      ),
    ).toEqual(avery);
    expect(LABEL_PAD).toBe(1.5);
  });

  it('picks Letter for the US, Canada and Mexico, A4 elsewhere', () => {
    expect(defaultSheet('en-US')).toBe('a5160');
    expect(defaultSheet('es-US')).toBe('a5160');
    expect(defaultSheet('en-CA')).toBe('a5160');
    expect(defaultSheet('es-MX')).toBe('a5160');
    expect(defaultSheet('en-GB')).toBe('l7160');
    expect(defaultSheet('')).toBe('l7160');
  });
});

describe('list lines', () => {
  it('reads an add-on after a space', () => {
    const enc = encodeLine('ean13', '9780306406157 51995', false) as Encoded;
    expect(enc.addon?.s).toBe('51995');
  });

  it('reads a number written with a space as one number', () => {
    expect((encodeLine('ean13', '4006381 33393', false) as Encoded).value).toBe('4006381333931');
  });

  it('explains add-ons of the wrong length', () => {
    const r = encodeLine('ean13', '5901234123457 123', false);
    expect(isRejected(r) && r.error).toBe(
      'After the number, an add-on is 2 or 5 digits; “123” has 3.',
    );
  });

  it('caches results by format, check setting and line', () => {
    const encoder = new LineEncoder();
    expect(encoder.encode('code39', 'AB', false)).toBe(encoder.encode('code39', 'AB', false));
    expect(encoder.encode('code39', 'AB', true)).not.toBe(encoder.encode('code39', 'AB', false));
  });
});

describe('fitting a label', () => {
  const enc = encode('ean13', '5901234123457') as Encoded;
  const options = { showText: true, bearer: true };

  it('keeps the size when it fits', () => {
    const fit = fitLabel('ean13', enc, { lw: 63.5, lh: 38.1 }, { x: 0.33, h: 22.85 }, options);
    expect(fit).toMatchObject({ x: 0.33, barH: 22.85, shrunk: false, shortened: false });
  });

  it('shrinks bars that are too wide, not below the minimum', () => {
    const fit = fitLabel('ean13', enc, { lw: 36, lh: 38.1 }, { x: 0.33, h: 15 }, options);
    expect(fit).toMatchObject({ shrunk: true });
    const tooNarrow = fitLabel('ean13', enc, { lw: 20, lh: 38.1 }, { x: 0.33, h: 15 }, options);
    expect('error' in tooNarrow && tooNarrow.error).toContain(
      'below the 0.264 mm minimum for EAN-13',
    );
  });

  it('shortens bars that are too tall, not below 5 mm', () => {
    const fit = fitLabel('ean13', enc, { lw: 63.5, lh: 21.2 }, { x: 0.33, h: 22.85 }, options);
    expect(fit).toMatchObject({ shortened: true });
    const tooShort = fitLabel('ean13', enc, { lw: 63.5, lh: 8 }, { x: 0.33, h: 22.85 }, options);
    expect('error' in tooShort && tooShort.error).toContain('under 5 mm');
  });
});

describe('planning a sheet', () => {
  it('counts labels and pages with copies and a starting label', () => {
    const plan = planSheet(input({ copies: 2, startAt: 20 }));
    expect(plan).toMatchObject({ labels: 4, pages: 2, perPage: 21, blocked: false });
    expect(report(plan).messages[0]?.text).toBe(
      '2 values × 2 copies → 4 labels on 2 pages of Avery L7160 (21 per page, starting at label 20).',
    );
    expect(report(plan).status).toBe('4 labels on 2 pages.');
  });

  it('lists lines with errors and skips or blocks them', () => {
    const plan = planSheet(input({ list: '590123412345\n12345\n\nabc' }));
    expect(plan.errors.map((e) => e.line)).toEqual([2, 4]);
    expect(plan.blocked).toBe(false);
    expect(report(plan).messages.at(-1)?.text).toBe('Those lines are left out of the sheet.');
    const strict = planSheet(input({ list: '590123412345\n12345', skipBad: false }));
    expect(strict.blocked).toBe(true);
    expect(report(strict, false).invalid).toBe(true);
  });

  it('shows the first eight errors and a count of the rest', () => {
    const plan = planSheet(input({ list: Array.from({ length: 11 }, () => 'x').join('\n') }));
    const errors = report(plan).messages.filter((m) => m.kind === 'error');
    expect(errors).toHaveLength(9);
    expect(errors.at(-1)?.text).toBe('And 3 more lines with errors.');
  });

  it('refuses an incomplete or oversized layout', () => {
    expect(planSheet(input({ geometry: { ...l7160, lw: null } })).geomError).toContain(
      'Fill in the label layout',
    );
    expect(planSheet(input({ geometry: { ...l7160, cols: 4 } })).geomError).toContain(
      'don’t fit on an A4 page',
    );
    expect(planSheet(input({ startAt: 22 })).geomError).toContain('1 to 21');
    expect(planSheet(input({ sizes: { x: 0.2, h: 22.85 } })).geomError).toContain(
      'thinner than labels',
    );
  });

  it('limits copies and the number of labels', () => {
    const capped = planSheet(input({ copies: 5000 }));
    expect(capped.copies).toBe(MAX_COPIES);
    expect(capped.copiesCapped).toBe(true);
    const many = planSheet(
      input({ list: Array.from({ length: 11 }, () => '590123412345').join('\n'), copies: 1000 }),
    );
    expect(many.limitError).toContain('That’s 11,000 labels on 524 pages');
    // Lines past the limit are not checked.
    const more = planSheet(
      input({ list: Array.from({ length: 12 }, () => '590123412345').join('\n'), copies: 1000 }),
    );
    expect(more.limitError).toContain('more than 10,000 labels');
    const status = report(more).status;
    expect(status).toBe(more.limitError);
    expect(status.endsWith('files.')).toBe(true);
    expect(status).not.toContain('..');
    expect(many.blocked).toBe(true);
  });

  it('keeps Code 128 lines as typed and trims other formats', () => {
    const plan = planSheet(input({ format: 'code128', list: '  x  ', sizes: { x: 0.33, h: 15 } }));
    expect(plan.items[0]?.enc.value).toBe('  x  ');
  });
});

describe('sheet pages', () => {
  it('draws outlines first, then each label', () => {
    const plan = planSheet(input());
    const g = plan.g;
    if (!g) throw new Error('no layout');
    const measure = () => 5;
    const page = sheetPage(plan, 0, { fg: '#000000', bg: null, outlines: true, measure });
    expect(page.content.startsWith(outlineOps(g))).toBe(true);
    expect(page.content.match(/ cm\n/g)).toHaveLength(2);
    expect(page.width).toBeCloseTo(595.2756, 3);
    const plain = sheetPage(plan, 0, { fg: '#000000', bg: null, outlines: false, measure });
    expect(plain.content.startsWith('q\n')).toBe(true);
    expect(plain.content).not.toContain('0.7 G');
  });
});
