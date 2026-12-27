import {
  PDFArray,
  PDFCheckBox,
  PDFDict,
  PDFDocument,
  PDFDropdown,
  PDFName,
  PDFOptionList,
  PDFRadioGroup,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFTextField,
  decodePDFRawStream,
  type PDFField,
  type PDFObject,
  type PDFPage,
} from 'pdf-lib';

// PDF Toolkit: the operations recorded in tests/golden/pdf/, and how a PDF is described. Saved
// PDFs differ byte for byte from run to run, so the golden files hold what can be checked:
// pages (marker text, size, rotation, images), form fields and their values.

/** Fixture files in tests/golden/pdf/fixtures/, made by pdf-fixtures.ts. */
export const pdfFixtures = ['a.pdf', 'b.pdf', 'form.pdf', 'image.png'] as const;
export type PdfFixture = (typeof pdfFixtures)[number];

/** A step in Arrange pages. Positions count from 1 in the order shown at that moment. */
export type ArrangeStep =
  | { select: number[] }
  | {
      action:
        | 'rotateLeft'
        | 'rotateRight'
        | 'delete'
        | 'moveEarlier'
        | 'moveLater'
        | 'moveFirst'
        | 'moveLast';
    };

export type ArrangeSave =
  | { save: 'all' | 'selected' }
  | { split: 'each' }
  | { split: 'every'; pages: number }
  | { split: 'ranges'; ranges: string };

export interface ArrangeCase {
  id: string;
  /** Files added together, in this order. */
  files: PdfFixture[];
  steps: ArrangeStep[];
  output: ArrangeSave;
  /** Page size and margin for image pages. */
  image?: { size: 'a4' | 'letter' | 'image'; margin: boolean };
}

/** A field value as typed or picked in Fill & sign. */
export type FillValue =
  { text: string } | { checked: boolean } | { choose: string } | { select: string };

export interface FillCase {
  id: string;
  file: PdfFixture;
  values: Record<string, FillValue>;
  flatten?: boolean;
}

export const arrangeCases: readonly ArrangeCase[] = [
  { id: 'merge', files: ['a.pdf', 'b.pdf'], steps: [], output: { save: 'all' } },
  { id: 'merge-form', files: ['form.pdf', 'a.pdf'], steps: [], output: { save: 'all' } },
  {
    id: 'reorder',
    files: ['a.pdf', 'b.pdf'],
    steps: [
      { select: [5] },
      { action: 'moveFirst' },
      { select: [2] },
      { action: 'moveLater' },
      { select: [1, 4] },
      { action: 'moveLast' },
      { select: [3] },
      { action: 'moveEarlier' },
    ],
    output: { save: 'all' },
  },
  {
    id: 'rotate',
    files: ['a.pdf', 'b.pdf'],
    steps: [
      { select: [1, 2, 3, 4, 5] },
      { action: 'rotateRight' },
      { select: [1] },
      { action: 'rotateRight' },
      { select: [2, 5] },
      { action: 'rotateLeft' },
      { action: 'rotateLeft' },
    ],
    output: { save: 'all' },
  },
  {
    id: 'delete',
    files: ['a.pdf', 'b.pdf'],
    steps: [{ select: [2, 4] }, { action: 'delete' }],
    output: { save: 'all' },
  },
  {
    id: 'save-selected',
    files: ['a.pdf', 'b.pdf'],
    steps: [{ select: [5, 1, 3] }],
    output: { save: 'selected' },
  },
  { id: 'split-each', files: ['a.pdf', 'b.pdf'], steps: [], output: { split: 'each' } },
  {
    id: 'split-every-2',
    files: ['a.pdf', 'b.pdf'],
    steps: [],
    output: { split: 'every', pages: 2 },
  },
  {
    id: 'split-ranges',
    files: ['a.pdf', 'b.pdf'],
    steps: [],
    output: { split: 'ranges', ranges: '1-2, 4, 5-' },
  },
  {
    id: 'split-one-range',
    files: ['a.pdf', 'b.pdf'],
    steps: [],
    output: { split: 'ranges', ranges: '2-4' },
  },
  {
    id: 'split-after-edits',
    files: ['b.pdf', 'a.pdf'],
    steps: [{ select: [1] }, { action: 'rotateRight' }, { select: [3] }, { action: 'delete' }],
    output: { split: 'every', pages: 3 },
  },
  {
    id: 'image-a4',
    files: ['image.png', 'b.pdf'],
    steps: [{ select: [1] }, { action: 'rotateRight' }],
    output: { save: 'all' },
    image: { size: 'a4', margin: true },
  },
  {
    id: 'image-letter',
    files: ['image.png'],
    steps: [],
    output: { save: 'all' },
    image: { size: 'letter', margin: false },
  },
  {
    id: 'image-own-size',
    files: ['image.png'],
    steps: [],
    output: { save: 'all' },
    image: { size: 'image', margin: true },
  },
];

const formValues: Record<string, FillValue> = {
  name: { text: 'Ada Lovelace' },
  comments: { text: 'First line\nSecond line, with "quotes" & ümlauts' },
  agree: { checked: true },
  color: { choose: 'green' },
  country: { select: 'France' },
  page2_note: { text: 'On page 2' },
};

export const fillCases: readonly FillCase[] = [
  { id: 'fill', file: 'form.pdf', values: formValues },
  { id: 'fill-flatten', file: 'form.pdf', values: formValues, flatten: true },
  { id: 'fill-clear', file: 'form.pdf', values: { reference: { text: '' }, name: { text: 'x' } } },
  { id: 'fill-unchanged', file: 'form.pdf', values: {} },
];

export interface PdfPageFacts {
  /** Text shown on the page by its content stream (the fixtures print one marker per page). */
  text: string[];
  mediaBox: number[];
  rotation: number;
  images: number;
  annotations: number;
}

export interface PdfFieldFacts {
  name: string;
  type: string;
  value: string | boolean | string[] | null;
  widgets: number;
}

export interface PdfFacts {
  producer: string | null;
  pageCount: number;
  pages: PdfPageFacts[];
  acroForm: boolean;
  fields: PdfFieldFacts[];
}

const round = (n: number) => Math.round(n * 100) / 100;

function streamsOf(doc: PDFDocument, contents: PDFObject | undefined): PDFStream[] {
  const obj = contents instanceof PDFRef ? doc.context.lookup(contents) : contents;
  if (obj instanceof PDFStream) return [obj];
  if (obj instanceof PDFArray) return obj.asArray().flatMap((item) => streamsOf(doc, item));
  return [];
}

function pageText(doc: PDFDocument, page: PDFPage): string[] {
  const out: string[] = [];
  for (const stream of streamsOf(doc, page.node.get(PDFName.of('Contents')))) {
    const bytes =
      stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode() : stream.getContents();
    const ops = Buffer.from(bytes).toString('latin1');
    for (const m of ops.matchAll(/<([0-9A-Fa-f\s]*)>\s*Tj|\(((?:\\.|[^\\)])*)\)\s*Tj/g)) {
      out.push(
        m[1] !== undefined
          ? Buffer.from(m[1].replace(/\s/g, ''), 'hex').toString('latin1')
          : (m[2] ?? '').replace(/\\(.)/g, '$1'),
      );
    }
  }
  return out;
}

function imageCount(doc: PDFDocument, page: PDFPage): number {
  const xobjects = page.node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict);
  if (!xobjects) return 0;
  return xobjects.values().filter((v) => {
    const obj = v instanceof PDFRef ? doc.context.lookup(v) : v;
    return obj instanceof PDFStream && obj.dict.get(PDFName.of('Subtype')) === PDFName.of('Image');
  }).length;
}

function fieldFacts(field: PDFField): PdfFieldFacts {
  let type = 'other';
  let value: PdfFieldFacts['value'] = null;
  if (field instanceof PDFTextField) [type, value] = ['text', field.getText() ?? null];
  else if (field instanceof PDFCheckBox) [type, value] = ['checkbox', field.isChecked()];
  else if (field instanceof PDFRadioGroup) [type, value] = ['radio', field.getSelected() ?? null];
  else if (field instanceof PDFDropdown) [type, value] = ['dropdown', field.getSelected()];
  else if (field instanceof PDFOptionList) [type, value] = ['listbox', field.getSelected()];
  return { name: field.getName(), type, value, widgets: field.acroField.getWidgets().length };
}

/** What the golden files record about a PDF. */
export async function describePdf(bytes: Uint8Array): Promise<PdfFacts> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const acroForm = !!doc.catalog.getAcroForm();
  return {
    producer: doc.getProducer() ?? null,
    pageCount: doc.getPageCount(),
    pages: doc.getPages().map((page) => {
      const box = page.getMediaBox();
      return {
        text: pageText(doc, page),
        mediaBox: [box.x, box.y, box.width, box.height].map(round),
        rotation: page.getRotation().angle,
        images: imageCount(doc, page),
        annotations: page.node.Annots()?.size() ?? 0,
      };
    }),
    acroForm,
    fields: acroForm ? doc.getForm().getFields().map(fieldFacts) : [],
  };
}

/** The entries of a ZIP with stored (uncompressed) entries, as the page writes them. */
export function readZip(bytes: Uint8Array): { name: string; bytes: Uint8Array }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries: { name: string; bytes: Uint8Array }[] = [];
  let at = 0;
  while (at + 30 <= bytes.length && view.getUint32(at, true) === 0x04034b50) {
    if (view.getUint16(at + 8, true) !== 0) throw new Error('compressed ZIP entry');
    const size = view.getUint32(at + 18, true);
    const nameLength = view.getUint16(at + 26, true);
    const extra = view.getUint16(at + 28, true);
    const start = at + 30 + nameLength + extra;
    entries.push({
      name: new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLength)),
      bytes: bytes.slice(start, start + size),
    });
    at = start + size;
  }
  return entries;
}
