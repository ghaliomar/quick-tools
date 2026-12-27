// Pixels of stroke, circle and fill groups drawn by the shared PNG writer in
// Chromium: line snapping, dashes, hairlines, colors per group, circles, arcs,
// fills, frames at the page edge, and a PNG file that decodes to the same
// pixels. Also renders a PDF whose pages share one content stream.

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { build, type Rolldown } from 'vite';
import type * as Shared from '../src/shared/export/index.ts';
import type { Drawing } from '../src/shared/export/index.ts';

const root = fileURLToPath(new URL('..', import.meta.url));

type SharedGlobal = { SharedExport: typeof Shared };

let bundle = '';

test.beforeAll(async () => {
  // The exporters as one script that defines window.SharedExport.
  const result = (await build({
    root,
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(new URL('../src/shared/export/index.ts', import.meta.url)),
        name: 'SharedExport',
        formats: ['iife'],
      },
    },
  })) as Rolldown.RolldownOutput[];
  const chunk = result[0]?.output[0];
  if (!chunk || chunk.type !== 'chunk') throw new Error('The exporters did not bundle');
  bundle = chunk.code;
});

// 24 by 24 pixels at one pixel per unit.
const drawing: Drawing = {
  width: 24,
  height: 24,
  rects: [],
  fg: '#000000',
  bg: '#ffffff',
  groups: [
    // Width 1 at x = 2.3: snapped to the center of column 2.
    {
      type: 'stroke',
      color: '#000000',
      width: 1,
      path: [
        ['M', 2.3, 0],
        ['L', 2.3, 24],
      ],
    },
    // Width 2 at y = 10.2: snapped to the edge between rows 9 and 10.
    {
      type: 'stroke',
      color: '#ff0000',
      width: 2,
      path: [
        ['M', 8, 10.2],
        ['L', 24, 10.2],
      ],
    },
    // Dashes of 2 and gaps of 2 along row 15.
    {
      type: 'stroke',
      color: '#0000ff',
      width: 1,
      dash: [2, 2],
      path: [
        ['M', 8, 15],
        ['L', 24, 15],
      ],
    },
    // A hairline down column 20, rows 0 to 7.
    {
      type: 'stroke',
      color: '#00ff00',
      width: 0,
      path: [
        ['M', 20, 0],
        ['L', 20, 8],
      ],
    },
    { type: 'circles', color: '#336699', circles: [[12, 4, 2.5]] },
    { type: 'stroke', color: '#ff8800', width: 1, path: [['A', 4, 20, 3, 270, 360]] },
    // A filled box over columns 8 to 13 and rows 18 to 21.
    {
      type: 'fill',
      color: '#aa00aa',
      path: [
        ['M', 8, 18],
        ['L', 14, 18],
        ['L', 14, 22],
        ['L', 8, 22],
      ],
    },
  ],
};

test('stroke and circle groups land on the expected pixels', async ({ page }) => {
  await page.goto('');
  await page.addScriptTag({ content: bundle });
  const result = await page.evaluate(async (d) => {
    const S = (globalThis as unknown as SharedGlobal).SharedExport;
    const canvas = S.drawRaster(d, { scale: 1 });
    const raster = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height);
    const blob = await S.drawingPng(d, { scale: 1, dpi: 300 });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const bitmap = await createImageBitmap(blob, {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    });
    const decoded = document.createElement('canvas');
    decoded.width = bitmap.width;
    decoded.height = bitmap.height;
    const g = decoded.getContext('2d');
    g?.drawImage(bitmap, 0, 0);
    const file = g?.getImageData(0, 0, bitmap.width, bitmap.height);
    return {
      width: canvas.width,
      height: canvas.height,
      raster: Array.from(raster?.data ?? []),
      file: Array.from(file?.data ?? []),
      info: S.readPngInfo(bytes),
    };
  }, drawing);

  expect([result.width, result.height]).toEqual([24, 24]);
  expect(result.info.width).toBe(24);
  expect(result.info.pixelsPerMetre).toBe(11811);
  expect(result.file).toEqual(result.raster);

  const px = (x: number, y: number) => {
    const i = (y * result.width + x) * 4;
    return result.raster.slice(i, i + 4);
  };
  const white = [255, 255, 255, 255];
  const hex = (h: string) => [
    parseInt(h.slice(1, 3), 16),
    parseInt(h.slice(3, 5), 16),
    parseInt(h.slice(5, 7), 16),
    255,
  ];

  // The black line fills column 2 and nothing next to it.
  for (let y = 0; y < 24; y++) {
    expect(px(2, y), `black at 2, ${y}`).toEqual(hex('#000000'));
    expect(px(1, y), `white at 1, ${y}`).toEqual(white);
    expect(px(3, y), `white at 3, ${y}`).toEqual(white);
  }

  // The red line fills rows 9 and 10 from column 8, with a sharp butt end.
  for (let x = 8; x < 24; x++) {
    for (const y of [9, 10]) expect(px(x, y), `red at ${x}, ${y}`).toEqual(hex('#ff0000'));
    for (const y of [8, 11]) expect(px(x, y), `white at ${x}, ${y}`).toEqual(white);
  }
  expect(px(7, 9)).toEqual(white);

  // The blue dashes cover two columns and skip two.
  for (let x = 8; x < 24; x++) {
    const on = (x - 8) % 4 < 2;
    expect(px(x, 15), `dash at ${x}`).toEqual(on ? hex('#0000ff') : white);
    expect(px(x, 14), `white above the dash at ${x}`).toEqual(white);
  }

  // The hairline is one whole pixel wide and ends at row 7.
  for (let y = 0; y < 8; y++) {
    expect(px(20, y), `green at 20, ${y}`).toEqual(hex('#00ff00'));
    expect(px(19, y)).toEqual(white);
    expect(px(21, y)).toEqual(white);
  }
  expect(px(20, 8)).toEqual(white);

  // The circle covers its center pixels in its own color and leaves the corners.
  expect(px(12, 4)).toEqual(hex('#336699'));
  expect(px(11, 3)).toEqual(hex('#336699'));
  expect(px(9, 1)).toEqual(white);
  expect(px(14, 7)).toEqual(white);

  // The orange arc passes near the center of pixel 5, 17 and not through the inside of its circle.
  const [r, , b] = px(5, 17);
  expect(r).toBe(255);
  expect(b).toBeLessThan(160);
  expect(px(5, 19)).toEqual(white);

  // The fill covers whole pixels (column 7 is left out: the arc ends there).
  for (let x = 8; x <= 14; x++) {
    for (let y = 17; y <= 22; y++) {
      const inside = x >= 8 && x <= 13 && y >= 18 && y <= 21;
      expect(px(x, y), `fill at ${x}, ${y}`).toEqual(inside ? hex('#aa00aa') : white);
    }
  }
});

test('a frame at the page edge is equally thick on all four sides', async ({ page }) => {
  await page.goto('');
  await page.addScriptTag({ content: bundle });
  // A4 in millimetres. At 300 dpi the canvas is 2480 by 3508 pixels for
  // 2480.31 by 3507.87, and at 150 dpi 1240 by 1754 for 1240.16 by 1753.94.
  const cases = [
    { dpi: 300, width: 0, expected: 1 },
    { dpi: 300, width: 0.1, expected: 1 },
    { dpi: 300, width: 0.5, expected: 6 },
    { dpi: 150, width: 0, expected: 1 },
    { dpi: 150, width: 0.1, expected: 1 },
    { dpi: 150, width: 0.5, expected: 3 },
  ];
  for (const c of cases) {
    const sides = await page.evaluate(({ dpi, width }) => {
      const S = (globalThis as unknown as SharedGlobal).SharedExport;
      const canvas = S.drawRaster(
        {
          width: 210,
          height: 297,
          rects: [],
          fg: '#000000',
          bg: '#ffffff',
          groups: [
            {
              type: 'stroke',
              color: '#000000',
              width,
              path: [['M', 0, 0], ['L', 210, 0], ['L', 210, 297], ['L', 0, 297], ['Z']],
            },
          ],
        },
        { scale: dpi / 25.4 },
      );
      const g = canvas.getContext('2d');
      if (!g) throw new Error('No canvas');
      const row = g.getImageData(0, Math.floor(canvas.height / 2), canvas.width, 1).data;
      const col = g.getImageData(Math.floor(canvas.width / 2), 0, 1, canvas.height).data;
      // Black pixels in a row from one end, then a white one.
      const run = (data: Uint8ClampedArray, n: number, fromEnd: boolean) => {
        let count = 0;
        for (let i = 0; i < n; i++) {
          const at = (fromEnd ? n - 1 - i : i) * 4;
          if (data[at] === 0 && data[at + 3] === 255) count++;
          else return data[at] === 255 ? count : -1;
        }
        return count;
      };
      return [
        run(row, canvas.width, false),
        run(row, canvas.width, true),
        run(col, canvas.height, false),
        run(col, canvas.height, true),
      ];
    }, c);
    expect(sides, `${c.dpi} dpi, ${c.width} mm: left, right, top, bottom`).toEqual(
      Array(4).fill(c.expected),
    );
  }
});

// pdf.js is vendored with the PDF Toolkit page. When that page moves to npm
// packages, this test should load pdf.js from there instead.
const pdfjsDir = fileURLToPath(new URL('../public/pdf/', import.meta.url));

test('100 dot grid pages sharing one content stream render the same', async ({ page }) => {
  test.skip(!existsSync(pdfjsDir + 'pdfjs.js'), 'pdf.js is not in public/pdf/');
  await page.goto('');
  await page.addScriptTag({ content: bundle });
  await page.addScriptTag({ content: await readFile(pdfjsDir + 'pdfjs.js', 'utf8') });
  await page.addScriptTag({ content: await readFile(pdfjsDir + 'pdfjs-worker.js', 'utf8') });
  const result = await page.evaluate(async () => {
    const S = (globalThis as unknown as SharedGlobal).SharedExport;
    type PdfJs = {
      GlobalWorkerOptions: { workerPort: Worker | null };
      getDocument(src: { data: Uint8Array }): {
        promise: Promise<{
          numPages: number;
          getPage(n: number): Promise<{
            getViewport(o: { scale: number }): { width: number; height: number };
            render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): {
              promise: Promise<void>;
            };
          }>;
        }>;
      };
    };
    const g = globalThis as unknown as { pdfjsLib: PdfJs; pdfjsWorkerCode: () => void };
    const url = URL.createObjectURL(
      new Blob(['(' + g.pdfjsWorkerCode.toString() + ')()'], { type: 'text/javascript' }),
    );
    g.pdfjsLib.GlobalWorkerOptions.workerPort = new Worker(url);

    const circles: [number, number, number][] = [];
    for (let x = 10; x <= 200; x += 5) for (let y = 10; y <= 287; y += 5) circles.push([x, y, 0.4]);
    const content = S.pdfPlaced(
      {
        width: 210,
        height: 297,
        rects: [],
        fg: '#000000',
        bg: null,
        groups: [{ type: 'circles', color: '#000000', circles }],
      },
      { scale: 72 / 25.4 },
    );
    const sheet = { width: 595.2756, height: 841.8898, content };
    const one = S.pdfDocument([sheet], { producer: 'p', shareContents: true });
    const pdf = S.pdfDocument(
      Array.from({ length: 100 }, () => sheet),
      { producer: 'p', shareContents: true },
    );
    const doc = await g.pdfjsLib.getDocument({ data: new TextEncoder().encode(pdf) }).promise;
    const render = async (n: number) => {
      const p = await doc.getPage(n);
      const viewport = p.getViewport({ scale: 1 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('No canvas');
      await p.render({ canvasContext: ctx, viewport }).promise;
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let dark = 0;
      for (let i = 3; i < data.length; i += 4) if ((data[i] ?? 0) > 128) dark++;
      return { dark, data: Array.from(data) };
    };
    const first = await render(1);
    const last = await render(100);
    return {
      pages: doc.numPages,
      growth: pdf.length - one.length,
      dark: first.dark,
      same:
        first.data.length === last.data.length && first.data.every((v, i) => v === last.data[i]),
    };
  });
  expect(result.pages).toBe(100);
  expect(result.growth).toBeLessThan(99 * 150);
  // 39 by 56 dots of about 2.3 pt across, each a few pixels at 72 dpi.
  expect(result.dark).toBeGreaterThan(39 * 56 * 2);
  expect(result.same).toBe(true);
});
