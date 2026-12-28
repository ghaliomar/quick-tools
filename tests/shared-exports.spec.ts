// Checks the PNG exporter in src/shared/export/ against the files the legacy QR
// Code and Barcode pages saved. tests/fixtures/shared/exports.json holds those
// files with the drawing and settings of each case. It was recorded from the
// legacy pages, which are gone, so it is frozen. The unit tests in
// src/shared/export/legacy.test.ts compare the SVG, PDF and EPS writers with it;
// PNG needs a canvas, so it is checked here, in the browser.

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { build, type Rolldown } from 'vite';
import type * as Shared from '../src/shared/export/index.ts';
import type { Drawing } from '../src/shared/export/index.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixturePath = fileURLToPath(new URL('fixtures/shared/exports.json', import.meta.url));

/** One case as stored in the fixture file. */
interface FixtureCase {
  name: string;
  drawing: Drawing;
  svg: { options: Shared.SvgOptions; output: string };
  pdf: {
    options: Omit<Shared.DrawingPdfOptions, 'measure'>;
    /** Width of each of the drawing's texts, as measured in the browser. */
    widths: number[];
    output: string;
  };
  eps: { options: Shared.EpsOptions; output: string };
  png: {
    options: Omit<Shared.PngOptions, 'canvas'>;
    width: number;
    height: number;
    pixelsPerMetre: number | null;
  };
}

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

test('PNG size and resolution match the recorded legacy files', async ({ page }) => {
  const { cases } = JSON.parse(await readFile(fixturePath, 'utf8')) as { cases: FixtureCase[] };
  expect(cases.length).toBeGreaterThan(0);
  await page.goto('');
  await page.addScriptTag({ content: bundle });
  for (const c of cases) {
    const png = await page.evaluate(async (fixture) => {
      const S = (globalThis as unknown as SharedGlobal).SharedExport;
      const blob = await S.drawingPng(fixture.drawing, fixture.png.options);
      return S.readPngInfo(new Uint8Array(await blob.arrayBuffer()));
    }, c);
    expect(
      { width: png.width, height: png.height, pixelsPerMetre: png.pixelsPerMetre },
      c.name,
    ).toEqual({ width: c.png.width, height: c.png.height, pixelsPerMetre: c.png.pixelsPerMetre });
  }
});
