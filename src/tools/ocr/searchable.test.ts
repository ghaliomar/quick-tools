import { readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { describePdf } from '../../../tests/golden/pdf.ts';
import {
  errorRate,
  fixture,
  imagePdf,
  layerFile,
  paragraphs,
  scannedPdf,
} from '../../../tests/ocr/fixtures.ts';
import { addTextLayers, mergePdfs } from './searchable';

// The searchable PDF writer with Tesseract's own PDFs (written by tests/ocr/make-fixtures.ts),
// read back with pdf.js. tests/ocr.spec.ts does the same through the page.

const read = (name: string) => new Uint8Array(readFileSync(fixture(name)));

interface Item {
  str: string;
  x: number;
  y: number;
}

async function textItems(bytes: Uint8Array): Promise<Item[][]> {
  const doc = await getDocument({ data: bytes.slice() }).promise;
  const pages: Item[][] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    pages.push(
      content.items.flatMap((i) =>
        'str' in i && i.str.trim()
          ? [{ str: i.str.trim(), x: i.transform[4] as number, y: i.transform[5] as number }]
          : [],
      ),
    );
  }
  await doc.loadingTask.destroy();
  return pages;
}

/** Words of right-to-left lines in reading order: lines from the top, words from the right. */
function readRtl(items: Item[], line: (i: Item) => number, along: (i: Item) => number): string {
  const lines = new Map<number, Item[]>();
  for (const item of items) {
    const key = Math.round(line(item) / 4);
    lines.set(key, [...(lines.get(key) ?? []), item]);
  }
  return [...lines.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([, list]) =>
      list
        .sort((a, b) => along(b) - along(a))
        .map((i) => i.str)
        .join(' '),
    )
    .join(' ');
}

describe('addTextLayers', () => {
  it('draws the text over the original pages and keeps their content', async () => {
    const original = read(scannedPdf);
    const out = await addTextLayers(original, [
      { index: 0, pdf: read(layerFile(1)), turn: 0 },
      { index: 1, pdf: read(layerFile(2)), turn: 0 },
    ]);
    const before = await describePdf(original);
    const after = await describePdf(out);
    expect(after.pageCount).toBe(2);
    after.pages.forEach((page, i) => {
      expect(page.mediaBox).toEqual(before.pages[i]?.mediaBox);
      expect(page.rotation).toBe(before.pages[i]?.rotation);
      expect(page.images).toEqual(before.pages[i]?.images);
      expect(page.forms).toHaveLength(1);
      expect(page.forms[0]?.paths).toBe(0);
    });
    // The text layer covers the visible box: page 1's CropBox, page 2's whole landscape page.
    expect(after.pages[0]?.forms[0]?.box).toEqual([20, 25, 380, 545]);
    expect(after.pages[1]?.forms[0]?.box).toEqual([0, 0, 595, 420]);

    const [english = [], arabic = []] = await textItems(out);
    // Page 1: in reading order, within the CropBox, in its top half.
    expect(errorRate(english.map((i) => i.str).join(' '), paragraphs.eng)).toBeLessThan(0.01);
    for (const item of english) {
      expect(item.x).toBeGreaterThanOrEqual(20);
      expect(item.x).toBeLessThan(400);
      expect(item.y).toBeGreaterThan(25 + 545 / 2);
    }
    // Page 2 is shown turned 90 degrees: the page's own x runs down the shown page and its y
    // from left to right. Lines are read from the top of the shown page (low x), words from
    // the right (high y), each word in logical order.
    for (const item of arabic) expect(item.x).toBeLessThan(595 / 2);
    const text = readRtl(
      arabic,
      (i) => -i.x,
      (i) => i.y,
    );
    expect(errorRate(text, paragraphs.ara)).toBeLessThan(0.05);
    expect(text.split(' ').slice(0, 3)).toEqual(['تعلم', 'اللغة', 'العربية']);
  });

  it('places the text of a page auto-rotate turned', async () => {
    // Page 2's text layer as if the page had been shown upside down and turned 180 degrees
    // before recognition: the layer then lands turned on the page.
    const out = await addTextLayers(read(scannedPdf), [
      { index: 1, pdf: read(layerFile(2)), turn: 180 },
    ]);
    const [, arabic = []] = await textItems(out);
    for (const item of arabic) expect(item.x).toBeGreaterThan(595 / 2);
  });
});

describe('mergePdfs', () => {
  it('joins Tesseract image PDFs and writes Arabic in visual order', async () => {
    const out = await mergePdfs([read(imagePdf), read(imagePdf)]);
    const facts = await describePdf(out);
    expect(facts.pageCount).toBe(2);
    expect(facts.pages[0]?.images).toHaveLength(1);
    const pages = await textItems(out);
    for (const items of pages) {
      const text = readRtl(
        items,
        (i) => i.y,
        (i) => i.x,
      );
      expect(errorRate(text, paragraphs.ara)).toBeLessThan(0.05);
    }
  });
});
