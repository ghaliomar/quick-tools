import { crc32, deflateSync } from 'node:zlib';
import { PDFDocument, StandardFonts, degrees, type PDFFont, type PDFPage } from 'pdf-lib';
import { writeGolden } from './files.ts';

// Writes the input files for the PDF golden tests to tests/golden/pdf/fixtures/. The output is
// the same on every run: no dates or IDs, and the PNG uses stored (uncompressed) deflate.
//
//   node tests/golden/pdf-fixtures.ts
//
// a.pdf     3 pages: A1 (A4), A2 (US Letter, landscape), A3 (A4, /Rotate 90)
// b.pdf     2 pages: B1 (400 x 300), B2 (300 x 400, /Rotate 180)
// form.pdf  2 pages with an AcroForm: text fields (one multiline, one filled in), a check box,
//           a radio group, a dropdown, and a text field on page 2
// image.png 40 x 20 pixels, RGB

const A4: [number, number] = [595.28, 841.89];

function marker(page: PDFPage, font: PDFFont, text: string) {
  page.drawText(text, { x: 40, y: page.getHeight() - 80, size: 36, font });
}

async function newDoc() {
  const doc = await PDFDocument.create({ updateMetadata: false });
  return { doc, font: await doc.embedFont(StandardFonts.Helvetica) };
}

async function pagesPdf(pages: { text: string; size: [number, number]; rotate?: number }[]) {
  const { doc, font } = await newDoc();
  for (const p of pages) {
    const page = doc.addPage(p.size);
    marker(page, font, p.text);
    if (p.rotate) page.setRotation(degrees(p.rotate));
  }
  return doc.save({ useObjectStreams: false });
}

async function formPdf() {
  const { doc, font } = await newDoc();
  const p1 = doc.addPage(A4);
  const p2 = doc.addPage(A4);
  marker(p1, font, 'F1');
  marker(p2, font, 'F2');
  const form = doc.getForm();
  form.createTextField('name').addToPage(p1, { x: 40, y: 700, width: 240, height: 22, font });
  const comments = form.createTextField('comments');
  comments.enableMultiline();
  comments.addToPage(p1, { x: 40, y: 600, width: 300, height: 70, font });
  const reference = form.createTextField('reference');
  reference.setText('Q-123');
  reference.addToPage(p1, { x: 360, y: 700, width: 150, height: 22, font });
  form.createCheckBox('agree').addToPage(p1, { x: 40, y: 560, width: 16, height: 16 });
  const color = form.createRadioGroup('color');
  for (const [i, option] of ['red', 'green', 'blue'].entries()) {
    color.addOptionToPage(option, p1, { x: 40 + 60 * i, y: 520, width: 16, height: 16 });
  }
  const country = form.createDropdown('country');
  country.addOptions(['Canada', 'France', 'Japan']);
  country.addToPage(p1, { x: 40, y: 470, width: 160, height: 22, font });
  form.createTextField('page2_note').addToPage(p2, { x: 40, y: 700, width: 240, height: 22, font });
  return doc.save({ useObjectStreams: false });
}

function png(
  width: number,
  height: number,
  pixel: (x: number, y: number) => [number, number, number],
) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) raw.set(pixel(x, y), y * (width * 3 + 1) + 1 + x * 3);
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 0 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

writeGolden(
  'pdf/fixtures/a.pdf',
  await pagesPdf([
    { text: 'A1', size: A4 },
    { text: 'A2', size: [792, 612] },
    { text: 'A3', size: A4, rotate: 90 },
  ]),
);
writeGolden(
  'pdf/fixtures/b.pdf',
  await pagesPdf([
    { text: 'B1', size: [400, 300] },
    { text: 'B2', size: [300, 400], rotate: 180 },
  ]),
);
writeGolden('pdf/fixtures/form.pdf', await formPdf());
writeGolden(
  'pdf/fixtures/image.png',
  png(40, 20, (x, y) => (x < 20 ? [200, 40, 40] : y < 10 ? [40, 160, 40] : [40, 40, 200])),
);
