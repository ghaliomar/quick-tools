// Writes the fixture PDFs in tests/pdf-sign/fixtures/ for the Fill & sign tests. Run with
// `npm run fixtures:pdf-sign`. The output is the same on every run: no dates or IDs.
//
// pages.pdf    5 pages that show differently: P1 A4; P2, P3 and P4 A4 with /Rotate 90, 180
//              and 270; P5 a 600 x 800 MediaBox with the CropBox [100 150 500 650].
// fields.pdf   2 pages with one field of each kind: text, multi-line, comb (6 cells), a text
//              field of at most 5 characters, password, read-only with a value, required, a
//              check box, a radio group, a drop-down, an editable drop-down, a multi-select
//              list box, a signature field and a push button. Page 2 has /Rotate 90 and a text
//              field.
// xfa-dynamic.pdf  an AcroForm with an /XFA entry and no fields, as dynamic XFA forms have.
// xfa-hybrid.pdf   an AcroForm with a text field and an /XFA entry.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFString,
  StandardFonts,
  degrees,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';

const dir = join(fileURLToPath(new URL('.', import.meta.url)), 'fixtures');
const A4: [number, number] = [595.28, 841.89];

async function newDoc() {
  const doc = await PDFDocument.create({ updateMetadata: false });
  return { doc, font: await doc.embedFont(StandardFonts.Helvetica) };
}

function marker(page: PDFPage, font: PDFFont, text: string) {
  const { x, y, height } = page.getCropBox();
  page.drawText(text, { x: x + 40, y: y + height - 80, size: 36, font });
}

async function pagesPdf() {
  const { doc, font } = await newDoc();
  for (const [i, rotate] of [0, 90, 180, 270].entries()) {
    const page = doc.addPage(A4);
    marker(page, font, `P${i + 1}`);
    if (rotate) page.setRotation(degrees(rotate));
  }
  const cropped = doc.addPage([600, 800]);
  cropped.setCropBox(100, 150, 400, 500);
  marker(cropped, font, 'P5');
  return doc.save({ useObjectStreams: false });
}

async function fieldsPdf() {
  const { doc, font } = await newDoc();
  const p1 = doc.addPage(A4);
  const p2 = doc.addPage(A4);
  p2.setRotation(degrees(90));
  marker(p1, font, 'F1');
  marker(p2, font, 'F2');
  const form = doc.getForm();
  const at = (y: number, width = 200, height = 20) => ({ x: 40, y, width, height, font });
  form.createTextField('single').addToPage(p1, at(740));
  const multi = form.createTextField('multi');
  multi.enableMultiline();
  multi.addToPage(p1, at(660, 260, 60));
  const comb = form.createTextField('comb');
  comb.setMaxLength(6);
  comb.enableCombing();
  comb.addToPage(p1, at(620, 180));
  const short = form.createTextField('short');
  short.setMaxLength(5);
  short.addToPage(p1, at(590));
  const password = form.createTextField('secret');
  password.enablePassword();
  password.addToPage(p1, at(560));
  const locked = form.createTextField('locked');
  locked.setText('Fixed');
  locked.enableReadOnly();
  locked.addToPage(p1, at(530));
  const required = form.createTextField('needed');
  required.enableRequired();
  required.addToPage(p1, at(500));
  form.createCheckBox('tick').addToPage(p1, { x: 40, y: 470, width: 16, height: 16 });
  const radio = form.createRadioGroup('size');
  for (const [i, option] of ['small', 'large'].entries())
    radio.addOptionToPage(option, p1, { x: 40 + 60 * i, y: 440, width: 16, height: 16 });
  const drop = form.createDropdown('fruit');
  drop.addOptions(['Apple', 'Pear']);
  drop.addToPage(p1, at(400, 160));
  const combo = form.createDropdown('city');
  combo.addOptions(['Lyon', 'Nice']);
  combo.enableEditing();
  combo.addToPage(p1, at(370, 160));
  const list = form.createOptionList('colors');
  list.addOptions(['Red', 'Green', 'Blue']);
  list.enableMultiselect();
  list.addToPage(p1, at(300, 160, 50));
  form.createButton('press').addToPage('Press', p1, at(260, 80));
  // A signature field: pdf-lib has no API for one.
  const ctx = doc.context;
  const sigWidget = ctx.register(
    ctx.obj({
      Type: 'Annot',
      Subtype: 'Widget',
      FT: 'Sig',
      T: PDFString.of('signhere'),
      Rect: [300, 200, 500, 240],
      F: 4,
      P: p1.ref,
    }),
  );
  p1.node.addAnnot(sigWidget);
  form.acroForm.dict.lookup(PDFName.of('Fields'), PDFArray).push(sigWidget);
  form.createTextField('turned').addToPage(p2, at(700));
  return doc.save({ useObjectStreams: false });
}

async function xfaPdf(withFields: boolean) {
  const { doc, font } = await newDoc();
  const page = doc.addPage(A4);
  marker(page, font, withFields ? 'X2' : 'X1');
  const form = doc.getForm();
  if (withFields)
    form.createTextField('name').addToPage(page, { x: 40, y: 700, width: 200, height: 20, font });
  const xfa = doc.context.register(
    doc.context.flateStream('<xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/"/>'),
  );
  form.acroForm.dict.set(PDFName.of('XFA'), doc.context.obj([PDFString.of('xdp'), xfa]));
  if (!withFields) doc.catalog.set(PDFName.of('NeedsRendering'), doc.context.obj(true));
  // Updating the field appearances would make pdf-lib drop the XFA entry.
  return doc.save({ useObjectStreams: false, updateFieldAppearances: false });
}

mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'pages.pdf'), await pagesPdf());
writeFileSync(join(dir, 'fields.pdf'), await fieldsPdf());
writeFileSync(join(dir, 'xfa-dynamic.pdf'), await xfaPdf(false));
writeFileSync(join(dir, 'xfa-hybrid.pdf'), await xfaPdf(true));
