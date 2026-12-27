// The form writer on the Fill & sign fixtures (tests/pdf-sign/fixtures/) and on small PDFs made
// here: reading the field model, appearances, filling, flattening, XFA, fonts for other
// scripts, saving and placing.
import { readFileSync } from 'node:fs';
import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNull,
  PDFString,
  decodePDFRawStream,
  type PDFRawStream,
} from '@cantoo/pdf-lib';
import { PDFDocument as Reader, type PDFTextField } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { describePdf } from '../../../../../tests/golden/pdf.ts';
import { notoSans } from '../../../../../tests/pdf-sign/fonts.ts';
import { FormLibWriter } from '../forms';
import { shownValue, textOps } from './appearance';
import { fillForm } from './fill';
import { balanceContent, countQ, flattenWidgets } from './flatten';
import { standardFor, type DrawFont } from './fonts';
import { drawPlacements } from './place';
import { pageGeometry, readForm, xfaKind } from './read';
import { dropUnreachable, EXTENSIONS_WARNING, prepareSave, SIGNATURE_WARNING } from './save';

const fixture = (name: string) =>
  new Uint8Array(
    readFileSync(new URL(`../../../../../tests/pdf-sign/fixtures/${name}`, import.meta.url)),
  );
const load = (name: string) => PDFDocument.load(fixture(name), { updateMetadata: false });
const N = PDFName.of;

describe('reading the form', () => {
  it('finds every kind of field with its flags', async () => {
    const form = readForm(await load('fields.pdf'));
    const by = Object.fromEntries(form.fields.map((f) => [f.name, f]));
    expect(form.fields.map((f) => f.type)).toEqual([
      'text',
      'text',
      'text',
      'text',
      'text',
      'text',
      'text',
      'checkbox',
      'radio',
      'dropdown',
      'dropdown',
      'listbox',
      'button',
      'signature',
      'text',
    ]);
    expect(by.multi).toMatchObject({ multiline: true });
    expect(by.comb).toMatchObject({ comb: true, maxLength: 6 });
    expect(by.short).toMatchObject({ comb: false, maxLength: 5 });
    expect(by.secret).toMatchObject({ password: true, multiline: false });
    expect(by.locked).toMatchObject({ readOnly: true, value: 'Fixed' });
    expect(by.needed).toMatchObject({ required: true, label: 'Needed' });
    expect(by.size?.options).toEqual([
      { value: '0', label: 'small' },
      { value: '1', label: 'large' },
    ]);
    expect(by.city).toMatchObject({ editable: true });
    expect(by.colors).toMatchObject({ multiSelect: true, value: [] });
    expect(by.signhere).toMatchObject({ signed: false });
    expect(by.turned?.widgets[0]?.page).toBe(1);
  });
  it('tells XFA forms apart', async () => {
    expect(xfaKind(await load('fields.pdf'))).toBe('none');
    expect(xfaKind(await load('xfa-hybrid.pdf'))).toBe('hybrid');
    expect(xfaKind(await load('xfa-dynamic.pdf'))).toBe('dynamic');
  });
  it('reads how pages are shown', async () => {
    const doc = await load('pages.pdf');
    expect(doc.getPages().map(pageGeometry)).toEqual([
      { view: [0, 0, 595.28, 841.89], rotate: 0 },
      { view: [0, 0, 595.28, 841.89], rotate: 90 },
      { view: [0, 0, 595.28, 841.89], rotate: 180 },
      { view: [0, 0, 595.28, 841.89], rotate: 270 },
      { view: [100, 150, 500, 650], rotate: 0 },
    ]);
  });
});

describe('unusual forms', () => {
  /** A one-page PDF with the given widgets, each a field of its own. */
  async function withWidgets(widgets: Record<string, unknown>[]) {
    const doc = await PDFDocument.create();
    const page = doc.addPage([300, 300]);
    const refs = widgets.map((w) =>
      doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Widget', ...w } as never)),
    );
    for (const r of refs) page.node.addAnnot(r);
    doc.catalog.set(N('AcroForm'), doc.context.obj({ Fields: refs }));
    return doc;
  }

  it('reads /MaxLen 0 as no limit', async () => {
    const doc = await withWidgets([
      { FT: 'Tx', T: PDFString.of('t'), MaxLen: 0, Rect: [0, 0, 100, 20] },
    ]);
    expect(readForm(doc).fields[0]?.maxLength).toBeNull();
  });

  it('skips widgets without a usable position, and says so', async () => {
    const doc = await withWidgets([
      { FT: 'Tx', T: PDFString.of('good'), Rect: [0, 0, 100, 20] },
      { FT: 'Tx', T: PDFString.of('bad'), Rect: [0, 0, 100] },
    ]);
    const form = readForm(doc);
    expect(form.fields.map((f) => f.name)).toEqual(['good']);
    expect(form.notes).toEqual([
      'A widget of “Bad” on page 1 has no usable position, so it is left as it is.',
    ]);
  });

  it('keeps the first kind when fields of different kinds share a name', async () => {
    const doc = await withWidgets([
      { FT: 'Tx', T: PDFString.of('same'), Rect: [0, 0, 100, 20] },
      { FT: 'Btn', T: PDFString.of('same'), Rect: [0, 40, 20, 60] },
    ]);
    const form = readForm(doc);
    expect(form.fields).toHaveLength(1);
    expect(form.fields[0]).toMatchObject({ type: 'text' });
    expect(form.fields[0]?.widgets).toHaveLength(1);
    expect(form.notes).toEqual([
      '“Same” is used by fields of different kinds; only its text fields can be filled here.',
    ]);
  });

  it('draws with a default appearance when /DA is broken', async () => {
    const doc = await withWidgets([
      {
        FT: 'Tx',
        T: PDFString.of('t'),
        DA: PDFString.of('/Helv Tf 1 0 rg'),
        Rect: [0, 0, 100, 20],
      },
    ]);
    await fillForm(doc, { t: 'Hi' });
    const facts = await describePdf(await doc.save());
    expect(facts.fields[0]?.widgets[0]?.appearance?.text).toEqual(['Hi']);
  });
});

describe('appearances', () => {
  const font: DrawFont = {
    name: 'F',
    ref: PDFNull,
    width: (t, size) => (t.length * size) / 2,
    encode: (t) => `(${t})`,
    changesDA: false,
  };
  it('draws comb fields one character per cell', () => {
    const ops = textOps(font, { align: 0, color: '0 g', maxLength: 4 }, ['ab'], 40, 20, 10, 'comb');
    expect(ops).toContain('2.5 7.2 Td\n(a) Tj\n10 0 Td\n(b) Tj');
  });
  it('centers and right-aligns single lines', () => {
    expect(
      textOps(font, { align: 1, color: '0 g', maxLength: null }, ['ab'], 40, 20, 10, 'single'),
    ).toContain('15 ');
    expect(
      textOps(font, { align: 2, color: '0 g', maxLength: null }, ['ab'], 40, 20, 10, 'single'),
    ).toContain('28 ');
  });
  it('shows values by kind', () => {
    const options = [
      { value: 'a', label: 'Apple' },
      { value: 'p', label: 'Pear' },
    ];
    expect(
      shownValue(
        { type: 'text', password: true, comb: false, multiline: false, options: null },
        'pw',
      ),
    ).toEqual({
      lines: ['********'],
      mode: 'single',
    });
    expect(
      shownValue({ type: 'dropdown', password: false, comb: false, multiline: false, options }, [
        'p',
      ]),
    ).toEqual({
      lines: ['Pear'],
      mode: 'single',
    });
    expect(
      shownValue({ type: 'listbox', password: false, comb: false, multiline: false, options }, [
        'p',
      ]),
    ).toEqual({
      lines: ['Apple', 'Pear'],
      mode: 'list',
      selected: [false, true],
    });
  });
  it('maps font names to standard fonts', () => {
    expect(standardFor('Helvetica-BoldOblique')).toBe('Helvetica-BoldOblique');
    expect(standardFor('ArialNarrow')).toBeNull();
    expect(standardFor('TimesNewRoman,Italic')).toBe('Times-Italic');
    expect(standardFor('Courier')).toBe('Courier');
  });
});

describe('filling', () => {
  it('sets values, keeps read-only fields and passwords out, and cuts text to its maximum length', async () => {
    const doc = await load('fields.pdf');
    const notes = await fillForm(doc, {
      locked: 'changed',
      short: '1234567',
      secret: 'hunter2',
      colors: ['Green', 'Blue'],
      city: ['Paris'],
    });
    expect(notes).toEqual([
      '“Secret” is a password field: the PDF shows asterisks, and the password itself is not saved.',
    ]);
    const form = readForm(doc);
    const by = Object.fromEntries(form.fields.map((f) => [f.name, f]));
    expect(by.locked?.value).toBe('Fixed');
    expect(by.short?.value).toBe('12345');
    expect(by.secret?.value).toBe('');
    expect(by.colors?.value).toEqual(['Green', 'Blue']);
    expect(by.colors?.terms[0]?.lookup(N('I'))?.toString()).toBe('[ 1 2 ]');
    expect(by.city?.value).toEqual(['Paris']);
  });

  it('draws fields that have a value and no look, and all of them under /NeedAppearances', async () => {
    const doc = await PDFDocument.load(
      readFileSync(
        new URL(
          '../../../../../tests/golden/pdf/fixtures/form-needappearances.pdf',
          import.meta.url,
        ),
      ),
    );
    await fillForm(doc, {});
    const acro = doc.catalog.lookup(N('AcroForm'), PDFDict);
    // Every field has a look now, so readers need not draw them.
    expect(acro.get(N('NeedAppearances'))).toBeUndefined();
    const facts = await describePdf(await doc.save());
    const text = (n: string) =>
      facts.fields.find((f) => f.name === n)?.widgets[0]?.appearance?.text;
    expect(text('prefilled')).toEqual(['From /V']);
    expect(text('stale')).toEqual(['Fresh']);
  });

  it('removes the XFA part of a hybrid form', async () => {
    const doc = await load('xfa-hybrid.pdf');
    const notes = await fillForm(doc, { name: 'Ada' });
    expect(notes.at(-1)).toMatch(/^This form also had an XFA/);
    expect(doc.catalog.lookup(N('AcroForm'), PDFDict).get(N('XFA'))).toBeUndefined();
  });

  it('draws other scripts with Noto Sans and puts it in the form', async () => {
    const doc = await load('fields.pdf');
    const notes = await fillForm(doc, { single: 'Ελλάδα' }, { unicodeFont: notoSans });
    expect(notes).toEqual([]);
    const f = readForm(doc).fields.find((x) => x.name === 'single');
    expect(f?.terms[0]?.lookup(N('DA'))?.toString()).toContain('/QTNoto 15 Tf');
    const reader = await Reader.load(await doc.save());
    expect((reader.getForm().getField('single') as PDFTextField).getText()).toBe('Ελλάδα');
  });

  it('draws text no font has as a picture, and says when it cannot', async () => {
    const png = readFileSync(
      new URL('../../../../../tests/golden/pdf/fixtures/image.png', import.meta.url),
    );
    let doc = await load('fields.pdf');
    let notes = await fillForm(
      doc,
      { single: '中文' },
      { unicodeFont: notoSans, textImage: async () => new Uint8Array(png) },
    );
    expect(notes).toEqual([
      '“Single” has characters no font here can draw as text (中 文), so its look is a picture of the text. The value itself is saved as typed.',
    ]);
    const saved = await doc.save();
    const facts = await describePdf(saved);
    expect(facts.fields.find((f) => f.name === 'single')?.widgets[0]?.appearance).toMatchObject({
      text: [],
    });
    // The picture is marked as variable text, so readers that draw values replace it.
    const look = readForm(await PDFDocument.load(saved))
      .fields.find((f) => f.name === 'single')
      ?.widgetDicts[0]?.lookup(N('AP'), PDFDict)
      .lookup(N('N')) as PDFRawStream;
    expect(Buffer.from(decodePDFRawStream(look).decode()).toString()).toMatch(
      /\/Tx BMC\nq [\d.]+ 0 0 [\d.]+ 0 0 cm \/Im0 Do Q\nEMC$/,
    );
    doc = await load('fields.pdf');
    notes = await fillForm(doc, { single: '中文' }, { unicodeFont: notoSans });
    expect(notes[0]).toMatch(/^“Single” has characters that cannot be drawn here \(中 文\)/);
    // The field keeps its border and background, and readers are asked to draw the value.
    expect(doc.catalog.lookup(N('AcroForm'), PDFDict).get(N('NeedAppearances'))).toBe(PDFBool.True);
    const after = await describePdf(await doc.save());
    expect(after.fields.find((f) => f.name === 'single')?.widgets[0]?.appearance?.text).toEqual([]);
    doc = await load('fields.pdf');
    notes = await fillForm(doc, { single: '中文' }, { unicodeFont: notoSans, flatten: true });
    expect(notes[0]).toBe(
      '“Single” has characters that cannot be drawn here (中 文), so the flattened page shows the field empty.',
    );
  });

  it('flattens, keeping nothing of the form', async () => {
    const doc = await load('fields.pdf');
    await fillForm(doc, { single: 'Flat', tick: 'Yes' }, { flatten: true });
    expect(doc.catalog.get(N('AcroForm'))).toBeUndefined();
    const facts = await describePdf(await doc.save());
    expect(facts.pages[0]?.annotations).toBe(0);
    expect(facts.pages[0]?.text).toContain('Flat');
  });
});

describe('flattening', () => {
  it('maps a turned appearance onto its widget rectangle', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([300, 300]);
    const ctx = doc.context;
    // A look 20 wide and 100 tall, turned a quarter by its /Matrix, for a 100 x 20 widget.
    const look = ctx.register(
      ctx.flateStream('0 0 20 100 re f', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 20, 100],
        Matrix: [0, 1, -1, 0, 100, 0],
      } as never),
    );
    const widget = ctx.register(
      ctx.obj({ Type: 'Annot', Subtype: 'Widget', Rect: [10, 10, 110, 30], AP: { N: look } }),
    );
    page.node.addAnnot(widget);
    expect(flattenWidgets(doc, null)).toBe(1);
    const facts = await describePdf(await doc.save());
    expect(facts.pages[0]?.forms.map((f) => f.box)).toEqual([[10, 10, 100, 20]]);
    expect(facts.pages[0]?.annotations).toBe(0);
  });
  it('counts unbalanced q and Q, skipping strings and inline images', () => {
    expect(countQ('q q (Q) Q')).toEqual({ open: 1, unmatched: 0 });
    expect(countQ('Q Q q % Q\n')).toEqual({ open: 1, unmatched: 2 });
    expect(countQ('BI /W 1 ID Q q EI Q')).toEqual({ open: 0, unmatched: 1 });
  });
  it('wraps page content so later drawing starts from the default state', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    page.node.set(
      N('Contents'),
      doc.context.register(doc.context.flateStream('Q 2 0 0 2 0 0 cm q')),
    );
    balanceContent(doc, page);
    const parts = (page.node.lookup(N('Contents'), PDFArray).asArray() as never[]).map((r) =>
      Buffer.from(decodePDFRawStream(doc.context.lookup(r) as PDFRawStream).decode()).toString(),
    );
    expect(parts).toEqual(['q\nq\n', 'Q 2 0 0 2 0 0 cm q', '\nQ\nQ']);
  });
});

describe('saving', () => {
  it('removes Reader extensions and warns about signatures', async () => {
    const doc = await load('fields.pdf');
    doc.catalog.set(N('Perms'), doc.context.obj({ UR3: {} }));
    const sig = readForm(doc).fields.find((f) => f.name === 'signhere');
    sig?.terms[0]?.set(N('V'), doc.context.obj({ Type: 'Sig' }));
    expect(prepareSave(doc)).toEqual([SIGNATURE_WARNING, EXTENSIONS_WARNING]);
    expect(doc.catalog.get(N('Perms'))).toBeUndefined();
  });
  it('drops objects nothing points to', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    const orphan = doc.context.register(doc.context.obj({ Secret: PDFString.of('old value') }));
    expect(dropUnreachable(doc)).toBeGreaterThan(0);
    expect(doc.context.lookup(orphan)).toBe(PDFNull);
  });
  it('keeps /NeedAppearances when a field could not be drawn', async () => {
    const doc = await load('fields.pdf');
    doc.catalog.lookup(N('AcroForm'), PDFDict).set(N('NeedAppearances'), PDFBool.True);
    await fillForm(doc, { single: '中文' });
    expect(doc.catalog.lookup(N('AcroForm'), PDFDict).get(N('NeedAppearances'))).toBe(PDFBool.True);
  });
});

describe('placing', () => {
  it('draws text upright on a turned page and flattens the fields under it', async () => {
    const doc = await load('fields.pdf');
    const t = readForm(doc).fields.find((f) => f.name === 'turned');
    expect(t).toBeDefined();
    // Page 2 is turned 90 degrees: a field at x 40..240, y 700..720 shows at the view's
    // left 700..720 and top 40..240.
    const notes = await drawPlacements(
      doc,
      [{ page: 1, x: 690, y: 50, w: 40, h: 14, text: 'Hi', size: 12, color: [0, 0, 0] }],
      {},
    );
    expect(notes).toEqual([
      'Form fields under a signature or text were made part of the page so they do not cover it: “Turned”.',
    ]);
    const facts = await describePdf(await doc.save());
    expect(facts.pages[1]?.text).toContain('Hi');
    expect(facts.pages[1]?.annotations).toBe(0);
  });
  it('writes text other scripts need with Noto Sans, and uses the picture when no font has it', async () => {
    const png = new Uint8Array(
      readFileSync(new URL('../../../../../tests/golden/pdf/fixtures/image.png', import.meta.url)),
    );
    const doc = await load('pages.pdf');
    await drawPlacements(
      doc,
      [
        { page: 0, x: 10, y: 10, w: 60, h: 14, text: 'Ελλάδα', size: 12 },
        { page: 0, x: 10, y: 40, w: 60, h: 14, text: '中文', size: 12, png },
      ],
      { unicodeFont: notoSans },
    );
    const facts = await describePdf(await doc.save());
    expect(facts.pages[0]?.images).toEqual([[10, 841.89 - 54, 60, 14]]);
    expect(facts.pages[0]?.text).toHaveLength(2);
  });
});

describe('the writer', () => {
  it('opens a form and saves filled copies from the original each time', async () => {
    const writer = new FormLibWriter();
    const opened = await writer.openForm(1, fixture('fields.pdf'));
    if (!opened.ok) throw new Error(opened.message);
    expect(opened.pageCount).toBe(2);
    expect(opened.form.xfa).toBe('none');
    expect(opened.form.pages[1]?.rotate).toBe(90);
    const first = await writer.fill(1, { values: { single: 'a' }, flatten: false, placements: [] });
    const second = await writer.fill(1, { values: {}, flatten: false, placements: [] });
    const text = async (bytes: Uint8Array) =>
      ((await Reader.load(bytes)).getForm().getField('single') as PDFTextField).getText();
    expect(await text(first.bytes)).toBe('a');
    expect(await text(second.bytes)).toBeUndefined();
    writer.close(1);
    await expect(writer.fill(1, { values: {}, flatten: false, placements: [] })).rejects.toThrow(
      'Unknown file 1',
    );
  });
  it('reports encrypted and damaged files', async () => {
    const writer = new FormLibWriter();
    expect(await writer.openForm(1, new TextEncoder().encode('%PDF-1.4 nothing'))).toMatchObject({
      ok: false,
      reason: 'damaged',
    });
  });
});
