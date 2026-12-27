// Writes the OCR fixtures in tests/ocr/fixtures/ (see fixtures.ts). Run with
// `npm run fixtures:ocr`. The paragraphs are drawn by Chromium with the system's fonts (Times
// New Roman for all three languages), so the images depend on the machine; the committed files
// are what the tests use. The Tesseract PDFs come from tesseract.js in Node, with the language
// data from node_modules.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { createWorker, OEM } from 'tesseract.js';
import {
  PDFDocument,
  type PDFName,
  type PDFPage,
  StandardFonts,
  concatTransformationMatrix,
  degrees,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
} from 'pdf-lib';
import { setPngDpi } from '../../src/shared/export/png.ts';
import {
  fixture,
  fixtureDir,
  imageFile,
  imagePdf,
  layerFile,
  mixedLines,
  mixedLinesImage,
  mixedPdf,
  mixedText,
  paragraphs,
  scannedPdf,
  watermarkPdf,
  watermarkText,
  type FixtureLang,
} from './fixtures.ts';

const DPI = 300;
const px = (pt: number) => Math.round((pt * DPI) / 72);

/** The paragraph as black text on white, `width` pixels wide, at 12 pt for 300 dpi. */
async function draw(page: Page, lang: FixtureLang, width: number, height?: number) {
  const rtl = lang === 'ara';
  await page.setViewportSize({ width, height: height ?? 1000 });
  await page.setContent(
    `<!doctype html><html lang="${lang}" dir="${rtl ? 'rtl' : 'ltr'}"><body style="margin:0;background:#fff">` +
      `<div id="p" style="box-sizing:border-box;width:${width}px;${height ? `height:${height}px;` : ''}` +
      `padding:${px(36)}px;font:${px(12)}px/1.45 'Times New Roman',serif;color:#000">` +
      `${paragraphs[lang]}</div></body></html>`,
  );
  return setPngDpi(await page.locator('#p').screenshot({ type: 'png' }), DPI);
}

/**
 * Draws an image with the matrix [a b c d e f], which maps the image's unit square onto the
 * page: (0, 0) is its lower left corner and (1, 1) its upper right.
 */
function placeImage(
  page: PDFPage,
  name: PDFName,
  m: [number, number, number, number, number, number],
) {
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(...m),
    drawObject(name),
    popGraphicsState(),
  );
}

mkdirSync(fixtureDir, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });

const images = new Map<FixtureLang, Uint8Array>();
for (const lang of Object.keys(paragraphs) as FixtureLang[]) {
  images.set(lang, await draw(page, lang, px(6 * 72)));
  writeFileSync(fixture(imageFile(lang)), images.get(lang) as Uint8Array);
}

{
  await page.setViewportSize({ width: px(7 * 72), height: 1000 });
  await page.setContent(
    `<!doctype html><html lang="en"><body style="margin:0;background:#fff">` +
      `<div id="p" style="width:${px(7 * 72)}px;padding:${px(30)}px;font:${px(12)}px/1.6 'Times New Roman',serif">` +
      mixedLines.map((l) => `<div dir="auto">${l}</div>`).join('') +
      `</div></body></html>`,
  );
  writeFileSync(
    fixture(mixedLinesImage),
    setPngDpi(await page.locator('#p').screenshot({ type: 'png' }), DPI),
  );
}

// A5 pages, 420 by 595 points.
const a5 = { w: 420, h: 595 };
const eng = await draw(page, 'eng', px(a5.w - 40), px(a5.h - 50));
const ara = await draw(page, 'ara', px(a5.w), px(a5.h));
await browser.close();

// Tesseract's own PDFs: the Arabic image with its text, and a text-only page for each page of
// scanned.pdf, as the page makes them.
{
  const require = createRequire(import.meta.url);
  const langPath = (code: string) =>
    dirname(require.resolve(`@tesseract.js-data/${code}/4.0.0_best_int/${code}.traineddata.gz`));
  const make = async (code: string, image: Uint8Array, textOnly: boolean, dpi: number) => {
    const worker = await createWorker(code, OEM.LSTM_ONLY, {
      langPath: langPath(code),
      cacheMethod: 'none',
    });
    await worker.setParameters({ user_defined_dpi: String(dpi) });
    const { data } = await worker.recognize(
      Buffer.from(image),
      { pdfTitle: '', pdfTextOnly: textOnly },
      { pdf: true, text: true },
    );
    await worker.terminate();
    return new Uint8Array(data.pdf ?? []);
  };
  writeFileSync(fixture(imagePdf), await make('ara', images.get('ara') as Uint8Array, false, DPI));
  writeFileSync(fixture(layerFile(1)), await make('eng', eng, true, DPI));
  writeFileSync(fixture(layerFile(2)), await make('ara', ara, true, DPI));
}

const date = new Date('2026-01-01T00:00:00Z');
const fixed = (doc: PDFDocument) => {
  doc.setCreationDate(date);
  doc.setModificationDate(date);
  doc.setProducer('quick-tools OCR fixtures');
};

{
  const doc = await PDFDocument.create();
  fixed(doc);
  // Page 1: the image fills the CropBox [20 25 400 570].
  const p1 = doc.addPage([a5.w, a5.h]);
  const crop = { x: 20, y: 25, width: a5.w - 40, height: a5.h - 50 };
  p1.setCropBox(crop.x, crop.y, crop.width, crop.height);
  placeImage(
    p1,
    p1.node.newXObject('Scan', (await doc.embedPng(eng)).ref),
    [380, 0, 0, 545, 20, 25],
  );
  // Page 2: landscape in its own coordinates, shown upright with /Rotate 90.
  const p2 = doc.addPage([a5.h, a5.w]);
  p2.setRotation(degrees(90));
  // The image's bottom edge runs up the page's right side and its top edge along the left
  // side, so with the page turned 90 degrees clockwise the image is upright.
  placeImage(
    p2,
    p2.node.newXObject('Scan', (await doc.embedPng(ara)).ref),
    [0, 420, -595, 0, 595, 0],
  );
  const bytes = await doc.save({ useObjectStreams: false });
  writeFileSync(fixture(scannedPdf), bytes);

  // The same pages with a small footer of real text.
  const marked = await PDFDocument.load(bytes);
  fixed(marked);
  const font = await marked.embedFont(StandardFonts.Helvetica);
  for (const p of marked.getPages()) p.drawText(watermarkText, { x: 30, y: 30, size: 6, font });
  writeFileSync(fixture(watermarkPdf), await marked.save({ useObjectStreams: false }));
}

{
  const doc = await PDFDocument.create();
  fixed(doc);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p1 = doc.addPage([a5.w, a5.h]);
  p1.drawText(mixedText, {
    x: 40,
    y: a5.h - 80,
    size: 12,
    font,
    maxWidth: a5.w - 80,
    lineHeight: 16,
  });
  const p2 = doc.addPage([a5.w, a5.h]);
  placeImage(
    p2,
    p2.node.newXObject('Scan', (await doc.embedPng(eng)).ref),
    [380, 0, 0, 545, 20, 25],
  );
  writeFileSync(fixture(mixedPdf), await doc.save({ useObjectStreams: false }));
}
