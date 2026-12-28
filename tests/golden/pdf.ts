import { inflateRawSync } from 'node:zlib';
import {
  PDFArray,
  PDFCheckBox,
  PDFDict,
  PDFDocument,
  PDFDropdown,
  PDFName,
  PDFOptionList,
  PDFRadioGroup,
  PDFRef,
  PDFStream,
  PDFTextField,
  type PDFField,
  type PDFObject,
  type PDFPage,
  type PDFWidgetAnnotation,
} from 'pdf-lib';
import { runContent, streamHash, streamText, type Drawn } from './pdf-content.ts';

// PDF Toolkit: the operations recorded in tests/golden/pdf/, and how a PDF is described. Saved
// PDFs differ byte for byte from run to run, so the golden files hold what can be checked:
// pages (text, size, rotation, image boxes), form fields with their values and the state and
// text of each widget's appearance.

/** Fixture files in tests/golden/pdf/fixtures/, frozen with the records made from them. */
export const pdfFixtures = [
  'a.pdf',
  'b.pdf',
  'form.pdf',
  'form-needappearances.pdf',
  'image.png',
] as const;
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
  {
    id: 'needappearances-fill',
    file: 'form-needappearances.pdf',
    values: { yes_only: { checked: true }, was_checked: { checked: false } },
  },
  {
    id: 'needappearances-fill-flatten',
    file: 'form-needappearances.pdf',
    values: { yes_only: { checked: true }, was_checked: { checked: false } },
    flatten: true,
  },
  {
    id: 'needappearances-flatten-unchanged',
    file: 'form-needappearances.pdf',
    values: {},
    flatten: true,
  },
];

export interface PdfPageFacts {
  /**
   * Text the page shows, in drawing order: its content streams and the Form XObjects they draw
   * with Do (such as flattened fields). The fixtures print one marker per page, such as "A1".
   */
  text: string[];
  mediaBox: number[];
  rotation: number;
  /** Each image drawn on the page, as the box [x, y, width, height] it covers. */
  images: number[][];
  /**
   * Each Form XObject the page draws (such as a flattened field), with the box its /BBox
   * covers and the number of path-painting operators inside it.
   */
  forms: { box: number[]; text: number; paths: number; hash: string }[];
  annotations: number;
}

export interface PdfWidgetFacts {
  /** Index of the page whose /Annots lists the widget, or null. */
  page: number | null;
  rect: number[];
  /** The appearance state /AS (check boxes and radio buttons), or null. */
  state: string | null;
  /**
   * The normal appearance /AP /N: null when missing. `states` lists its states when it has
   * one appearance per state, and `looks` a hash of each state's stream. `text`, `paths` and
   * `hash` describe the appearance in use (empty, 0 and null when /AS names no state).
   *
   * Path counts and hashes describe how the legacy page and pdf-lib draw; ports compare
   * through pdfFacts, which only keeps whether something is drawn or marked.
   */
  appearance: {
    states: string[] | null;
    looks: Record<string, string> | null;
    text: string[];
    paths: number;
    hash: string | null;
  } | null;
}

export interface PdfFieldFacts {
  name: string;
  type: string;
  value: string | boolean | string[] | null;
  widgets: PdfWidgetFacts[];
}

export interface PdfFacts {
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

function pageDrawing(doc: PDFDocument, page: PDFPage): Drawn {
  const src = streamsOf(doc, page.node.get(PDFName.of('Contents')))
    .map(streamText)
    .join('\n');
  return runContent(doc.context, src, page.node.Resources(), {
    text: [],
    images: [],
    paths: 0,
    forms: [],
  });
}

function widgetFacts(doc: PDFDocument, widget: PDFWidgetAnnotation, pages: Map<PDFObject, number>) {
  const r = widget.getRectangle();
  const state = widget.dict.lookup(PDFName.of('AS'));
  const ap = widget.dict.lookup(PDFName.of('AP'));
  const normal = ap instanceof PDFDict ? ap.lookup(PDFName.of('N')) : undefined;
  let appearance: PdfWidgetFacts['appearance'] = null;
  const drawn = (stream: PDFObject | undefined) => {
    if (!(stream instanceof PDFStream)) return { text: [], paths: 0, hash: null };
    const res = stream.dict.lookup(PDFName.of('Resources'));
    const out = runContent(
      doc.context,
      streamText(stream),
      res instanceof PDFDict ? res : undefined,
      {
        text: [],
        images: [],
        paths: 0,
        forms: [],
      },
    );
    return { text: out.text, paths: out.paths, hash: streamHash(stream) };
  };
  if (normal instanceof PDFStream) appearance = { states: null, looks: null, ...drawn(normal) };
  else if (normal instanceof PDFDict) {
    const looks: Record<string, string> = {};
    for (const key of normal.keys().sort((x, y) => x.decodeText().localeCompare(y.decodeText()))) {
      const look = normal.lookup(key);
      if (look instanceof PDFStream) looks[key.decodeText()] = streamHash(look);
    }
    appearance = {
      states: Object.keys(looks),
      looks,
      ...drawn(state instanceof PDFName ? normal.lookup(state) : undefined),
    };
  }
  return {
    page: pages.get(widget.dict) ?? null,
    rect: [r.x, r.y, r.width, r.height].map(round),
    state: state instanceof PDFName ? state.decodeText() : null,
    appearance,
  };
}

function fieldFacts(
  doc: PDFDocument,
  field: PDFField,
  pages: Map<PDFObject, number>,
): PdfFieldFacts {
  let type = 'other';
  let value: PdfFieldFacts['value'] = null;
  if (field instanceof PDFTextField) [type, value] = ['text', field.getText() ?? null];
  else if (field instanceof PDFCheckBox) [type, value] = ['checkbox', field.isChecked()];
  else if (field instanceof PDFRadioGroup) [type, value] = ['radio', field.getSelected() ?? null];
  else if (field instanceof PDFDropdown) [type, value] = ['dropdown', field.getSelected()];
  else if (field instanceof PDFOptionList) [type, value] = ['listbox', field.getSelected()];
  const widgets = field.acroField.getWidgets().map((w) => widgetFacts(doc, w, pages));
  return { name: field.getName(), type, value, widgets };
}

/** What the golden files record about a PDF. */
export async function describePdf(bytes: Uint8Array): Promise<PdfFacts> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const acroForm = !!doc.catalog.getAcroForm();
  // Which page each annotation is on.
  const annotationPages = new Map<PDFObject, number>();
  doc.getPages().forEach((page, i) => {
    for (const ref of page.node.Annots()?.asArray() ?? []) {
      const annot = ref instanceof PDFRef ? doc.context.lookup(ref) : ref;
      if (annot) annotationPages.set(annot, i);
    }
  });
  return {
    pageCount: doc.getPageCount(),
    pages: doc.getPages().map((page) => {
      const box = page.getMediaBox();
      const drawing = pageDrawing(doc, page);
      return {
        text: drawing.text,
        mediaBox: [box.x, box.y, box.width, box.height].map(round),
        rotation: page.getRotation().angle,
        images: drawing.images,
        forms: drawing.forms,
        annotations: page.node.Annots()?.size() ?? 0,
      };
    }),
    acroForm,
    fields: acroForm
      ? doc
          .getForm()
          .getFields()
          .map((f) => fieldFacts(doc, f, annotationPages))
      : [],
  };
}

/**
 * The entries of a ZIP file, stored or deflated. Sizes and offsets come from the central
 * directory, so entries written with a data descriptor (sizes after the data) work too.
 */
export function readZip(bytes: Uint8Array): { name: string; bytes: Uint8Array }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end of central directory record: 22 bytes plus a comment of up to 65,535.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('not a ZIP file: no end of central directory record');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const entries: { name: string; bytes: Uint8Array }[] = [];
  for (let k = 0; k < count; k++) {
    if (view.getUint32(at, true) !== 0x02014b50)
      throw new Error(`bad central directory entry ${k}`);
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    if (view.getUint32(local, true) !== 0x04034b50) throw new Error(`bad local header for ${name}`);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    if (method !== 0 && method !== 8) throw new Error(`${name}: ZIP compression method ${method}`);
    entries.push({
      name,
      bytes: method === 8 ? new Uint8Array(inflateRawSync(data)) : data.slice(),
    });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** A file in tests/golden/pdf/: one saved PDF, or the PDFs in a saved ZIP. */
export type PdfRecord = { download: string } & (
  { pdf: PdfFacts } | { files: { name: string; pdf: PdfFacts }[] }
);

/** A Form XObject on a page, as pdfFacts gives it to ports. */
export type PortForm =
  | { box: number[]; kind: 'box'; marked: boolean | 'unknown' }
  | { box: number[]; kind: 'field' | 'other'; drawn: boolean };

/** A widget, as pdfFacts gives it to ports. */
export interface PortWidget {
  page: number | null;
  rect: number[];
  state: string | null;
  /** Null when the widget has no normal appearance. */
  appearance:
    null | { states: string[] | null; marked: boolean } | { text: string[]; drawn: boolean };
}

export interface PortPdfFacts {
  pageCount: number;
  pages: (Omit<PdfPageFacts, 'forms'> & { forms: PortForm[] })[];
  acroForm: boolean;
  fields: (Omit<PdfFieldFacts, 'widgets'> & { widgets: PortWidget[] })[];
}

const isBox = (type: string) => type === 'checkbox' || type === 'radio';
const sameBox = (a: number[], b: number[]) =>
  a.length === b.length && a.every((v, i) => Math.abs(v - (b[i] ?? 0)) < 0.01);

/**
 * What a port must reproduce for an operation: the facts of each saved PDF, in order. File
 * names, the page labels shown and the field list are page text and may change.
 *
 * Path counts and hashes are reduced to what does not depend on how the legacy page and
 * pdf-lib draw. A check box or radio button is `marked` when the look in use is not its /Off
 * look. Any other widget, and any other flattened field, is `drawn` when it draws text or
 * paths. Flattened check boxes and radio buttons are found by their box (within 0.01) among
 * the widgets of `input`, the facts of the PDF that was opened (`describePdf` of its fixture).
 * One is `marked: true` when it draws one of that widget's non-Off looks or a new look with
 * text in it (a check mark drawn with a font), `false` when it draws the widget's /Off look,
 * and `'unknown'` when it draws a new look without text, which could be an empty box or a
 * check mark drawn with paths.
 */
export function pdfFacts(r: PdfRecord, input?: PdfFacts): PortPdfFacts[] {
  const inputWidgets = (input?.fields ?? []).flatMap((f) =>
    f.widgets.map((w) => ({ type: f.type, w })),
  );
  const one = (pdf: PdfFacts): PortPdfFacts => ({
    pageCount: pdf.pageCount,
    acroForm: pdf.acroForm,
    pages: pdf.pages.map((page, i) => ({
      ...page,
      forms: page.forms.map((form): PortForm => {
        const from = inputWidgets.find((x) => x.w.page === i && sameBox(x.w.rect, form.box));
        if (from && isBox(from.type)) {
          const looks = from.w.appearance?.looks ?? {};
          const on = Object.entries(looks).filter(([k]) => k !== 'Off');
          let marked: boolean | 'unknown' = 'unknown';
          if (on.some(([, h]) => h === form.hash)) marked = true;
          else if (form.hash === looks.Off) marked = false;
          else if (form.text > 0) marked = true;
          return { box: form.box, kind: 'box', marked };
        }
        return {
          box: form.box,
          kind: from ? 'field' : 'other',
          drawn: form.text > 0 || form.paths > 0,
        };
      }),
    })),
    fields: pdf.fields.map((f) => ({
      ...f,
      widgets: f.widgets.map((w): PortWidget => {
        const a = w.appearance;
        let appearance: PortWidget['appearance'] = null;
        if (a && isBox(f.type))
          appearance = {
            states: a.states,
            marked: a.hash !== null && a.hash !== (a.looks?.Off ?? null),
          };
        else if (a) appearance = { text: a.text, drawn: a.text.length > 0 || a.paths > 0 };
        return { page: w.page, rect: w.rect, state: w.state, appearance };
      }),
    })),
  });
  return 'pdf' in r ? [one(r.pdf)] : r.files.map((f) => one(f.pdf));
}
