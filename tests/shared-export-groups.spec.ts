// Pixels of stroke groups and circle groups drawn by the shared PNG writer in
// Chromium: line snapping, dashes, hairlines, colors per group, circles and
// arcs, and a PNG file that decodes to the same pixels.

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
});
