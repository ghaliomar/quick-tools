import { readFile, writeFile } from 'node:fs/promises';
import { deflateRawSync, inflateSync } from 'node:zlib';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { readPngInfo } from '../src/shared/export/png';
import { fileURLToPath } from 'node:url';

// Diagram Scratchpad (diagram/): WaveDrom on the page, Graphviz in a worker,
// Mermaid loaded on first use.

const MERMAID_FILES = /mermaid|Diagram-|-definition-|cytoscape|katex|elk-|dagre|d3-scale/;

/**
 * Collects console errors and warnings, uncaught exceptions, failed requests,
 * dialogs, script requests and every request that leaves the site. Requests
 * to other hosts are blocked.
 */
async function watch(page: Page, { allowCsp = false } = {}) {
  const { baseURL } = test.info().project.use;
  if (!baseURL) throw new Error('baseURL is not set in playwright.config.ts');
  const { origin } = new URL(baseURL);
  const problems: string[] = [];
  const external: string[] = [];
  const scripts: string[] = [];
  await page.route(
    (url) => /^https?:/.test(url.href) && url.origin !== origin,
    (route) => {
      external.push(route.request().url());
      return route.abort('blockedbyclient');
    },
  );
  page.on('console', (msg) => {
    if (allowCsp && msg.text().includes('Content Security Policy')) return;
    // The test reads the preview image's blob; it can be replaced meanwhile.
    if (msg.location().url.startsWith('blob:') && msg.text().includes('ERR_FILE_NOT_FOUND')) return;
    if (msg.type() === 'error' || msg.type() === 'warning') {
      problems.push(`console ${msg.type()}: ${msg.text()}`);
    }
  });
  page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
  page.on('dialog', (dialog) => {
    problems.push(`dialog: ${dialog.message()}`);
    void dialog.dismiss();
  });
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.endsWith('.js')) scripts.push(path.slice(path.lastIndexOf('/') + 1));
  });
  page.on('requestfailed', (request) => {
    const reason = request.failure()?.errorText ?? '';
    // Requests cut off by a reload, the test's own reads of a preview image
    // that was replaced meanwhile, and requests the page's CSP refused.
    if (external.includes(request.url()) || reason === 'net::ERR_ABORTED') return;
    if (request.url().startsWith('blob:') && reason === 'net::ERR_FILE_NOT_FOUND') return;
    if (allowCsp && reason === 'csp') return;
    problems.push(`request failed: ${request.url()} (${request.failure()?.errorText})`);
  });
  return { problems, external, scripts };
}

/** A share link's hash, written the way the page writes it. */
function shareHash(language: string, source: string): string {
  return `#lang=${language}&z=${deflateRawSync(Buffer.from(source, 'utf8')).toString('base64url')}`;
}

const output = (page: Page) => page.locator('.diagram-output');
const preview = (page: Page) => page.locator('.diagram-output img');
const errorLine = (page: Page) => page.locator('.diagram-error');
const editor = (page: Page) => page.getByRole('textbox', { name: /source$/ });

/** Waits until the preview shows the current source. */
async function drawn(page: Page) {
  await expect(preview(page)).toBeVisible();
  await expect(output(page)).not.toHaveClass(/diagram-stale/);
  await expect(errorLine(page)).toBeEmpty();
}

/** The SVG markup behind the preview image. */
function previewMarkup(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const image = document.querySelector<HTMLImageElement>('.diagram-output img');
    if (!image) throw new Error('no preview');
    return (await fetch(image.src)).text();
  });
}

/** What in an SVG file could load something or run script. */
function unsafeParts(markup: string): string[] {
  const found: string[] = [];
  if (/<script/i.test(markup)) found.push('script');
  if (/foreignObject/i.test(markup)) found.push('foreignObject');
  if (/<image|<feImage/i.test(markup)) found.push('image');
  if (/javascript:/i.test(markup)) found.push('javascript: URL');
  if (/\son[a-z]+=/i.test(markup)) found.push('event attribute');
  if (/href="(?!#)/i.test(markup)) found.push('external href');
  if (/url\(\s*['"]?(?!#)/i.test(markup)) found.push('external url()');
  if (/@import|@font-face/i.test(markup)) found.push('@import');
  return found;
}

async function chooseExample(page: Page, label: string) {
  await page.getByLabel('Examples').selectOption({ label });
}

async function download(page: Page, button: string) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: button, exact: true }).click(),
  ]);
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

/** Facts about an SVG file, read in the page. */
function svgFacts(page: Page, text: string) {
  return page.evaluate((markup) => {
    const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
    const svg = doc.documentElement;
    return {
      parsed: !doc.querySelector('parsererror'),
      name: svg.localName,
      namespace: svg.namespaceURI,
      width: svg.getAttribute('width'),
      height: svg.getAttribute('height'),
      text: [...svg.querySelectorAll('text')].map((node) => node.textContent ?? '').join(' '),
    };
  }, text);
}

/** The preview drawing's size in CSS px, from its width and height. */
async function previewSize(page: Page) {
  const box = await preview(page).evaluate((image: HTMLImageElement) => ({
    width: Number(image.getAttribute('width')),
    height: Number(image.getAttribute('height')),
  }));
  return box;
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  return results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
}

test.use({ viewport: { width: 1280, height: 900 } });

const EXAMPLES = [
  { label: 'WaveDrom: clock, data and bus', text: 'Bus transfer' },
  { label: 'WaveDrom: 32-bit control register', text: 'PRESCALE' },
  { label: 'WaveDrom: logic', text: 'cout' },
  { label: 'Graphviz: state machine', text: 'IDLE' },
  { label: 'Mermaid: sequence diagram', text: 'Not Modified' },
  { label: 'Mermaid: flowchart', text: 'Merge' },
];

test('draws every example without console errors or outside requests', async ({ page }) => {
  const { problems, external } = await watch(page);
  await page.goto('diagram/');
  await drawn(page);
  for (const example of EXAMPLES) {
    await chooseExample(page, example.label);
    await expect.poll(() => previewMarkup(page)).toContain(example.text);
    await drawn(page);
    await expect(page.locator('.ui-preview-caption')).toContainText(' px · PNG ');
    expect(unsafeParts(await previewMarkup(page))).toEqual([]);
  }
  expect(problems).toEqual([]);
  expect(external).toEqual([]);
});

test('loads Mermaid only for Mermaid diagrams', async ({ page }) => {
  const { problems, scripts } = await watch(page);
  await page.goto('diagram/');
  await drawn(page);
  await chooseExample(page, 'WaveDrom: 32-bit control register');
  await expect.poll(() => previewMarkup(page)).toContain('PRESCALE');
  await page.getByRole('tab', { name: 'Graphviz' }).click();
  await expect.poll(() => previewMarkup(page)).toContain('IDLE');
  await page.getByLabel('Layout engine').selectOption('circo');
  await expect.poll(() => previewMarkup(page)).toContain('IDLE');
  await drawn(page);
  expect(scripts.some((name) => name.startsWith('graphviz-worker'))).toBe(true);
  expect(scripts.filter((name) => MERMAID_FILES.test(name))).toEqual([]);
  await page.getByRole('tab', { name: 'Mermaid' }).click();
  await expect.poll(() => previewMarkup(page)).toContain('Browser');
  expect(scripts.some((name) => name.startsWith('mermaid-render'))).toBe(true);
  expect(scripts.some((name) => name.startsWith('sequenceDiagram'))).toBe(true);
  // Each diagram type loads its own code.
  expect(scripts.some((name) => name.startsWith('flowDiagram'))).toBe(false);
  await expect(page.locator('.diagram-busy')).toBeEmpty();
  // Flowcharts use dagre; ELK loads only when a diagram asks for it.
  await chooseExample(page, 'Mermaid: flowchart');
  await expect.poll(() => previewMarkup(page)).toContain('Merge');
  expect(scripts.some((name) => name.startsWith('flowDiagram'))).toBe(true);
  expect(scripts.some((name) => name.startsWith('elk-'))).toBe(false);
  expect(problems).toEqual([]);
});

test('shows errors with the line and keeps the last drawing, dimmed', async ({ page }) => {
  const { problems } = await watch(page);
  await page.goto('diagram/');
  await drawn(page);
  await editor(page).fill("{ signal: [\n  { name: 'a' wave: '01' }\n] }");
  await expect(errorLine(page)).toHaveText(/^Line 2: invalid character 'w'/);
  await expect(output(page)).toHaveClass(/diagram-stale/);
  await expect(preview(page)).toBeVisible();

  await editor(page).fill('(function () { window.pwned = 1; return { signal: [] }; })()');
  await expect(errorLine(page)).toContainText('read as JSON5 only');
  expect(await page.evaluate(() => (window as { pwned?: number }).pwned)).toBeUndefined();

  await page.getByRole('tab', { name: 'Graphviz' }).click();
  await drawn(page);
  await editor(page).fill('digraph {\n  a -> b;\n  c -> ;\n}');
  await expect(errorLine(page)).toHaveText(/^Line 3: Syntax error in line 3/);
  await expect(output(page)).toHaveClass(/diagram-stale/);

  await page.getByRole('tab', { name: 'Mermaid' }).click();
  await drawn(page);
  await editor(page).fill('flowchart TD\n  A --> B\n  B --> C(\n');
  await expect(errorLine(page)).toHaveText(/^Line 3: /);
  await expect(output(page)).toHaveClass(/diagram-stale/);
  await editor(page).fill('flowchart TD\n  A --> B\n');
  await drawn(page);
  expect(problems).toEqual([]);
});

test('counts Mermaid error lines in the editor, after front matter, directives and comments', async ({
  page,
}) => {
  const { problems } = await watch(page);
  await page.goto('diagram/');
  await page.getByRole('tab', { name: 'Mermaid' }).click();
  await drawn(page);
  const cases = [
    ['---\ntitle: Demo\nconfig:\n  theme: forest\n---\nflowchart TD\n  A --> B\n  B --> C(\n', 8],
    ['%%{init: {"theme": "forest"}}%%\nflowchart TD\n  A --> B\n  B --> C(\n', 4],
    ['\n%% notes\n\nflowchart TD\n  %% inside\n  A --> B\n  B --> C(\n', 7],
    // A Langium parser, which puts its own position in the message.
    ['---\ntitle: Pie\n---\npie\n  "a" : x\n', 5],
  ] as const;
  for (const [source, line] of cases) {
    await editor(page).fill(source);
    await expect(errorLine(page)).toHaveText(new RegExp(`^Line ${line}: `));
    await expect(errorLine(page)).not.toContainText('on line');
    await editor(page).fill('flowchart TD\n  A --> B\n');
    await drawn(page);
  }
  expect(problems).toEqual([]);
});

test('does not draw a large saved Mermaid source until asked', async ({ page }) => {
  const { problems, scripts } = await watch(page);
  // Over 20 KB, mostly comments, so it draws quickly once asked.
  const notes = Array.from({ length: 300 }, (_, index) => `%% note ${index} ${'x'.repeat(70)}`);
  const source = `flowchart TD\n${notes.join('\n')}\n  big --> source\n`;
  await page.addInitScript((saved) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem(
      'quick-tools:diagram',
      JSON.stringify({ language: 'mermaid', sources: { mermaid: saved } }),
    );
  }, source);
  await page.goto('diagram/');
  await expect(
    page.getByText('Large Mermaid sources are not drawn when the page opens.'),
  ).toBeVisible();
  await expect(preview(page)).toHaveCount(0);
  expect(scripts.filter((name) => MERMAID_FILES.test(name))).toEqual([]);
  await editor(page).press('Control+Enter');
  await expect(preview(page)).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(
    page.getByText('Large Mermaid sources are not drawn when the page opens.'),
  ).toBeVisible();
  expect(problems).toEqual([]);
});

test('waits for a pause in typing; Ctrl+Enter draws at once; Tab inserts spaces', async ({
  page,
}) => {
  await page.goto('diagram/');
  await drawn(page);
  await page.getByRole('tab', { name: 'Graphviz' }).click();
  await drawn(page);
  await page.clock.install();
  await editor(page).fill('digraph { first -> second }');
  await page.clock.runFor(300);
  expect(await previewMarkup(page)).not.toContain('first');
  await page.clock.runFor(300);
  await expect.poll(() => previewMarkup(page)).toContain('first');
  await editor(page).fill('digraph { third }');
  await editor(page).press('Control+Enter');
  await page.clock.runFor(50);
  await expect.poll(() => previewMarkup(page)).toContain('third');

  await editor(page).press('End');
  await editor(page).press('Tab');
  await expect(editor(page)).toHaveValue('digraph { third }  ');
  await editor(page).press('Escape');
  await editor(page).press('Tab');
  await expect(editor(page)).not.toBeFocused();
});

test('stops a Graphviz layout after 10 s and starts a new worker', async ({ page }) => {
  test.setTimeout(60_000);
  const { problems } = await watch(page);
  await page.goto('diagram/');
  await page.getByRole('tab', { name: 'Graphviz' }).click();
  await drawn(page);
  // The worker that drew the first graph is the one that must stop.
  const worker = page.workers().find((entry) => entry.url().includes('graphviz-worker'));
  expect(worker).toBeDefined();
  const closed = new Promise<void>((resolve) => worker?.on('close', () => resolve()));
  // A dense random graph that dot takes minutes to lay out.
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const edges = Array.from(
    { length: 2000 },
    () => `n${Math.floor(random() * 200)} -> n${Math.floor(random() * 200)};`,
  );
  await editor(page).fill(`digraph { ${edges.join(' ')} }`);
  await editor(page).press('Control+Enter');
  await expect(errorLine(page)).toContainText('longer than 10 s and was stopped', {
    timeout: 20_000,
  });
  await closed;
  await editor(page).fill('digraph { after -> timeout }');
  await expect.poll(() => previewMarkup(page)).toContain('after');
  await drawn(page);
  expect(problems).toEqual([]);
});

test('downloads SVG, PNG and PDF of each language', async ({ page }) => {
  const { problems } = await watch(page);
  await page.goto('diagram/');
  await drawn(page);
  for (const example of [EXAMPLES[0], EXAMPLES[3], EXAMPLES[5]]) {
    if (!example) continue;
    await chooseExample(page, example.label);
    await expect.poll(() => previewMarkup(page)).toContain(example.text);
    await drawn(page);
    const size = await previewSize(page);

    const svg = await download(page, 'Download SVG');
    expect(svg.name).toBe('diagram.svg');
    const text = svg.bytes.toString('utf8');
    expect(text.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg')).toBe(true);
    expect(unsafeParts(text)).toEqual([]);
    const facts = await svgFacts(page, text);
    expect(facts).toMatchObject({
      parsed: true,
      name: 'svg',
      namespace: 'http://www.w3.org/2000/svg',
    });
    expect(facts.text).toContain(example.text);
    const unit = example.label.startsWith('Graphviz') ? 'pt' : 'px';
    expect(facts.width).toMatch(new RegExp(`^[\\d.]+${unit}$`));

    const png = await download(page, 'Download PNG');
    expect(png.name).toBe('diagram.png');
    const info = readPngInfo(png.bytes);
    // 2x by default: two pixels per px, recorded as 192 dpi.
    expect(Math.abs(info.width - size.width * 2)).toBeLessThanOrEqual(2);
    expect(Math.abs(info.height - size.height * 2)).toBeLessThanOrEqual(2);
    expect(info.dpi).toBeCloseTo(192, 1);

    const pdf = await download(page, 'Download PDF');
    expect(pdf.name).toBe('diagram.pdf');
    const doc = await PDFDocument.load(pdf.bytes);
    expect(doc.getPageCount()).toBe(1);
    const page1 = doc.getPage(0);
    expect(Math.abs(page1.getWidth() - size.width * 0.75)).toBeLessThan(1);
    expect(Math.abs(page1.getHeight() - size.height * 0.75)).toBeLessThan(1);
  }
  expect(problems).toEqual([]);
});

// pdf.js from npm, served to a page of the site under a test-only path. The
// index page is used because the Diagram Scratchpad's CSP would refuse it.
const pdfjsBuild = fileURLToPath(new URL('../node_modules/pdfjs-dist/build/', import.meta.url));
const pdfjsFiles = ['pdf.min.mjs', 'pdf.worker.min.mjs', 'pdf.renderer.min.mjs'];

interface PdfCheck {
  text: string;
  sizes: number[];
  /** Horizontal runs of ink in the PNG, and those the PDF does not draw. */
  lines: number;
  missingLines: number;
  inkPdf: number;
  inkPng: number;
  /** Share of 8 by 8 pixel blocks whose ink differs by more than 12 pixels. */
  differing: number;
  width: number;
  height: number;
  pngWidth: number;
  pngHeight: number;
}

/** The first page's content stream, inflated, and its font resources by name. */
async function pageContent(pdf: Buffer): Promise<{ content: string; fonts: Map<string, string> }> {
  const doc = await PDFDocument.load(pdf);
  const page = doc.getPage(0);
  const fonts = new Map<string, string>();
  const resources = page.node.Resources()?.lookup(PDFName.of('Font'));
  if (resources instanceof PDFDict) {
    for (const [key, value] of resources.entries()) {
      const font = doc.context.lookup(value);
      if (font instanceof PDFDict) {
        fonts.set(key.decodeText(), String(font.get(PDFName.of('BaseFont'))));
      }
    }
  }
  const stream = doc.context.lookup(page.node.Contents());
  if (!(stream instanceof PDFRawStream)) throw new Error('No content stream');
  return { content: inflateSync(stream.contents).toString('latin1'), fonts };
}

/** The strings a PDF draws in a bold font, read from its page content. */
async function boldTexts(pdf: Buffer): Promise<string[]> {
  const { content, fonts } = await pageContent(pdf);
  const bold: string[] = [];
  let font = '';
  for (const match of content.matchAll(/\/(\w+) [\d.]+ Tf|\(((?:\\.|[^\\)])*)\) Tj/g)) {
    if (match[1]) font = fonts.get(match[1]) ?? '';
    else if (/Bold/.test(font) && match[2]) bold.push(match[2]);
  }
  return bold;
}

/** Reads a PDF with pdf.js and compares its rendering with a PNG of the same drawing. */
async function checkPdf(page: Page, pdf: Buffer, png: Buffer): Promise<PdfCheck> {
  await page.route('**/__pdfjs/*', async (route) => {
    const name = new URL(route.request().url()).pathname.split('/').pop() ?? '';
    if (!pdfjsFiles.includes(name)) return route.abort();
    await route.fulfill({
      contentType: 'text/javascript',
      body: await readFile(pdfjsBuild + name, 'utf8'),
    });
  });
  await page.goto('');
  return page.evaluate(
    async ([pdfData, pngData]) => {
      const base = new URL('__pdfjs/', location.href).href;
      const pdfjs = (await import(base + 'pdf.min.mjs')) as typeof import('pdfjs-dist');
      pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
      pdfjs.GlobalWorkerOptions.rendererSrc = base + 'pdf.renderer.min.mjs';
      const doc = await pdfjs.getDocument({ data: new Uint8Array(pdfData) }).promise;
      const pdfPage = await doc.getPage(1);
      const content = await pdfPage.getTextContent();
      const items = content.items.flatMap((item) =>
        'str' in item && item.str.trim()
          ? [{ str: item.str, transform: item.transform as number[] }]
          : [],
      );
      const text = items.map((item) => item.str).join(' ');
      const sizes = items.map((item) => Math.hypot(item.transform[0] ?? 0, item.transform[1] ?? 0));

      const bitmap = await createImageBitmap(
        new Blob([new Uint8Array(pngData)], { type: 'image/png' }),
      );
      // 1 px of the drawing is 0.75 pt, so pdf.js renders at 4 × 4/3 to match a
      // 4x PNG. At that size the 0.5 px level lines of WaveDrom are 2 pixels wide.
      const viewport = pdfPage.getViewport({ scale: 16 / 3 });
      const width = bitmap.width;
      const height = bitmap.height;
      const rendered = document.createElement('canvas');
      rendered.width = Math.round(viewport.width);
      rendered.height = Math.round(viewport.height);
      await pdfPage.render({ canvas: rendered, viewport, background: '#ffffff' }).promise;
      const pixels = (source: CanvasImageSource) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('no context');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
        context.drawImage(source, 0, 0, width, height);
        const data = context.getImageData(0, 0, width, height).data;
        const ink = new Float32Array(width * height);
        for (let i = 0; i < ink.length; i++) {
          const lum =
            0.299 * (data[i * 4] ?? 0) +
            0.587 * (data[i * 4 + 1] ?? 0) +
            0.114 * (data[i * 4 + 2] ?? 0);
          ink[i] = lum < 200 ? 1 : 0;
        }
        return ink;
      };
      const a = pixels(rendered);
      const b = pixels(bitmap);
      const sum = (values: Float32Array) => values.reduce((total, value) => total + value, 0);
      let blocks = 0;
      let differing = 0;
      for (let y = 0; y + 8 <= height; y += 8) {
        for (let x = 0; x + 8 <= width; x += 8) {
          let inkA = 0;
          let inkB = 0;
          for (let dy = 0; dy < 8; dy++) {
            for (let dx = 0; dx < 8; dx++) {
              inkA += a[(y + dy) * width + x + dx] ?? 0;
              inkB += b[(y + dy) * width + x + dx] ?? 0;
            }
          }
          blocks++;
          if (Math.abs(inkA - inkB) > 12) differing++;
        }
      }
      // Horizontal lines in the PNG (runs of at least 60 pixels, 15 px of the
      // drawing) that the PDF does not draw within two rows. WaveDrom's flat
      // level lines are thin, so they barely change the block counts above.
      let lines = 0;
      let missingLines = 0;
      for (let y = 0; y < height; y++) {
        let x = 0;
        while (x < width) {
          if (!b[y * width + x]) {
            x++;
            continue;
          }
          const start = x;
          while (x < width && b[y * width + x]) x++;
          if (x - start < 60) continue;
          lines++;
          let covered = 0;
          for (let cx = start; cx < x; cx++) {
            for (let dy = -2; dy <= 2; dy++) {
              if (a[(y + dy) * width + cx]) {
                covered++;
                break;
              }
            }
          }
          if (covered < 0.8 * (x - start)) missingLines++;
        }
      }
      return {
        text,
        sizes,
        lines,
        missingLines,
        inkPdf: sum(a),
        inkPng: sum(b),
        differing: differing / blocks,
        width: rendered.width,
        height: rendered.height,
        pngWidth: width,
        pngHeight: height,
      };
    },
    [[...pdf], [...png]] as const,
  );
}

const PDF_LABELS: Record<string, string[]> = {
  'WaveDrom: clock, data and bus': [
    'Bus transfer',
    'clk',
    'data',
    'req',
    'ack',
    'head',
    'body',
    'tail',
    '0',
    '10',
  ],
  'WaveDrom: 32-bit control register': [
    'EN',
    'IE',
    'MODE',
    'PRESCALE',
    'COUNT',
    'LOCK',
    'RW',
    'RO',
    '31',
    '16',
  ],
  'WaveDrom: logic': ['sum', 'cout', 'cin'],
  'Graphviz: state machine': ['IDLE', 'START', 'DATA', 'STOP', 'ERROR', 'mid-bit', 'glitch'],
  'Mermaid: sequence diagram': ['Browser', 'Server', 'GET', 'Not', 'Modified', 'Runs', 'cached'],
  'Mermaid: flowchart': ['Change', 'Tests', 'Review', 'Fix', 'Approved?', 'Merge', 'yes', 'no'],
};

/** Extra drawings for the PDF check, typed into the editor. */
const PDF_SOURCES = [
  {
    name: 'WaveDrom: narrow skin',
    tab: 'WaveDrom',
    skin: 'narrow',
    source: "{ signal: [{ name: 'r', wave: '1...0...1.' }, { name: 'clk', wave: 'p.........' }] }",
    labels: ['r', 'clk'],
  },
  {
    name: 'WaveDrom: low key skin',
    tab: 'WaveDrom',
    skin: 'lowkey',
    source: "{ signal: [{ name: 'r', wave: '1...0...1.' }, { name: 'clk', wave: 'p.........' }] }",
    labels: ['r', 'clk'],
  },
  {
    name: 'WaveDrom: high, low and z',
    tab: 'WaveDrom',
    skin: 'default',
    source:
      "{ signal: [{ name: 'sel', wave: '0..1..0...' }, { name: 'irq', wave: 'z..1..z.0.' }, { name: 'bus', wave: 'x.=.z.=.x.', data: ['A', 'B'] }] }",
    labels: ['sel', 'irq', 'bus', 'A', 'B'],
  },
  {
    name: 'Mermaid: class diagram',
    tab: 'Mermaid',
    source:
      'classDiagram\n  Animal <|-- Duck\n  Animal <|-- Fish\n  Animal : +int age\n  Animal : +isMammal()\n  class Duck {\n    +swim()\n  }\n',
    labels: ['Animal', 'Duck', 'Fish', 'age', 'swim()'],
    bold: ['Animal', 'Duck', 'Fish'],
  },
];

test('PDF files hold every label as text and draw what the PNG shows', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const { problems } = await watch(page);
  await page.goto('diagram/');
  await drawn(page);
  await page.getByLabel('PNG scale').selectOption('4');
  await page.getByLabel('Background').selectOption('white');
  const reader = await context.newPage();
  const cases: { name: string; labels: string[]; bold?: string[]; show: () => Promise<void> }[] = [
    ...EXAMPLES.map((example) => ({
      name: example.label,
      labels: PDF_LABELS[example.label] ?? [],
      show: async () => {
        await chooseExample(page, example.label);
        await expect.poll(() => previewMarkup(page)).toContain(example.text);
      },
    })),
    ...PDF_SOURCES.map((entry) => ({
      name: entry.name,
      labels: entry.labels,
      ...('bold' in entry && { bold: entry.bold }),
      show: async () => {
        await page.getByRole('tab', { name: entry.tab }).click();
        if (entry.skin) await page.getByLabel('Skin').selectOption(entry.skin);
        await editor(page).fill(entry.source);
        await expect.poll(() => previewMarkup(page)).toContain(entry.labels[0] ?? '');
      },
    })),
  ];
  for (const { name, labels, bold, show } of cases) {
    await show();
    await drawn(page);
    const png = await download(page, 'Download PNG');
    const pdf = await download(page, 'Download PDF');
    const result = await checkPdf(reader, pdf.bytes, png.bytes);
    if (process.env.DEBUG_PDF) {
      const file = `test-results/${name.replace(/\W+/g, '-')}`;
      await writeFile(`${file}.pdf`, pdf.bytes);
      await writeFile(`${file}.png`, png.bytes);
      const { text, sizes, ...numbers } = result;
      console.log(name, JSON.stringify(numbers), text.slice(0, 80), Math.min(...sizes));
    }
    for (const label of labels) expect(result.text, name).toContain(label);
    if (bold) expect(await boldTexts(pdf.bytes), name).toEqual(expect.arrayContaining(bold));
    expect(Math.min(...result.sizes), name).toBeGreaterThan(4);
    expect(Math.abs(result.width - result.pngWidth), name).toBeLessThanOrEqual(4);
    expect(Math.abs(result.height - result.pngHeight), name).toBeLessThanOrEqual(4);
    // Every horizontal line of the PNG is in the PDF.
    expect(result.missingLines, name).toBe(0);
    // Same lines, shapes and labels: about as much ink, in the same places.
    // Label fonts differ (standard PDF fonts against the browser's), so a few
    // blocks around the text do not match.
    expect(result.inkPdf / result.inkPng, name).toBeGreaterThan(0.9);
    expect(result.inkPdf / result.inkPng, name).toBeLessThan(1.15);
    expect(result.differing, name).toBeLessThan(0.04);
  }
  expect(problems).toEqual([]);
});

test('PDF files are the same in light and dark mode, with currentColor in black', async ({
  page,
}) => {
  const { problems } = await watch(page);
  await page.goto('diagram/');
  await drawn(page);
  const sources = [
    {
      tab: 'Mermaid',
      source:
        'gantt\n  dateFormat YYYY-MM-DD\n  axisFormat %d %b\n  title Plan\n  section Build\n  Parser :a1, 2026-01-05, 5d\n  Writer :after a1, 4d\n',
      text: 'Parser',
    },
    {
      tab: 'WaveDrom',
      source:
        "{ signal: [{ name: ['tspan', { style: 'fill:currentColor' }, 'ink'], wave: '01.0' }] }",
      text: 'ink',
    },
  ];
  for (const { tab, source, text } of sources) {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.getByRole('tab', { name: tab }).click();
    await editor(page).fill(source);
    await expect.poll(() => previewMarkup(page)).toContain(text);
    await drawn(page);
    const light = await pageContent((await download(page, 'Download PDF')).bytes);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(() => previewMarkup(page)).not.toBe('');
    await drawn(page);
    const dark = await pageContent((await download(page, 'Download PDF')).bytes);
    expect(dark.content, tab).toBe(light.content);
    // currentColor is black, as in the SVG and PNG files: no ink from the page's
    // text color (#1c2220 in light mode, a light grey in dark mode).
    expect(light.content, tab).toMatch(/\b0\.? g\b|\b0\.? 0\.? 0\.? (rg|RG)\b|\b0\.? G\b/);
    expect(light.content, tab).not.toMatch(/0\.11 0\.13 0\.13 (rg|RG)/);
  }
  expect(problems).toEqual([]);
});

test('PNG scale, white background and file names', async ({ page }) => {
  await page.goto('diagram/');
  await drawn(page);
  await page.getByLabel('PNG scale').selectOption('4');
  await page.getByLabel('Background').selectOption('white');
  await expect(page.locator('.ui-preview-caption')).toContainText('at 384 dpi');
  const size = await previewSize(page);
  const png = await download(page, 'Download PNG');
  const info = readPngInfo(png.bytes);
  expect(Math.abs(info.width - size.width * 4)).toBeLessThanOrEqual(4);
  expect(info.dpi).toBeCloseTo(384, 1);
  const corner = await page.evaluate(
    async (data) => {
      const bitmap = await createImageBitmap(
        new Blob([new Uint8Array(data)], { type: 'image/png' }),
      );
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('no context');
      context.drawImage(bitmap, 0, 0);
      return [...context.getImageData(0, 0, 1, 1).data];
    },
    [...png.bytes],
  );
  expect(corner).toEqual([255, 255, 255, 255]);

  // An opened file names the downloads and picks the language.
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open file' }).click();
  await (
    await chooser
  ).setFiles({
    name: 'uart rx.gv',
    mimeType: 'text/plain',
    buffer: Buffer.from('digraph { opened -> file }'),
  });
  await expect(page.getByRole('tab', { name: 'Graphviz' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect.poll(() => previewMarkup(page)).toContain('opened');
  const svg = await download(page, 'Download SVG');
  expect(svg.name).toBe('uart rx.svg');
});

test('copies a share link that opens the same diagram', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('diagram/');
  await drawn(page);
  await page.getByRole('tab', { name: 'Mermaid' }).click();
  const source = 'flowchart LR\n  a["Grüße & 東京"] --> b{"x = 1?"}\n';
  await editor(page).fill(source);
  await expect.poll(() => previewMarkup(page)).toContain('東京');
  await drawn(page);
  const markup = await previewMarkup(page);
  await page.getByRole('button', { name: 'Share link' }).click();
  await expect(page.getByText('Share link copied')).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/\/quick-tools\/diagram\/#lang=mermaid&z=[A-Za-z0-9_-]+$/);

  // A new visitor with other saved sources: the link replaces only the Mermaid source.
  const other = await context.newPage();
  await other.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem(
      'quick-tools:diagram',
      JSON.stringify({ language: 'dot', sources: { dot: 'digraph { kept }', mermaid: 'pie' } }),
    );
  });
  await other.goto(link);
  await expect(editor(other)).toHaveValue(source);
  await expect(other.getByRole('tab', { name: 'Mermaid' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await drawn(other);
  expect(await previewMarkup(other)).toBe(markup);
  expect(new URL(other.url()).hash).toBe('');
  await other.getByRole('tab', { name: 'Graphviz' }).click();
  await expect(editor(other)).toHaveValue('digraph { kept }');
});

test('keeps the language, sources and settings after a reload', async ({ page }) => {
  const { problems } = await watch(page);
  await page.goto('diagram/');
  await drawn(page);
  await editor(page).fill("{ signal: [{ name: 'saved', wave: '0101' }] }");
  await page.getByLabel('Skin').selectOption('narrow');
  await page.getByRole('tab', { name: 'Graphviz' }).click();
  await editor(page).fill('digraph { also -> saved }');
  await page.getByLabel('Layout engine').selectOption('neato');
  await page.getByLabel('Background').selectOption('white');
  await page.getByRole('button', { name: '100%' }).click();
  await expect.poll(() => previewMarkup(page)).toContain('also');
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Graphviz' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(editor(page)).toHaveValue('digraph { also -> saved }');
  await expect(page.getByLabel('Layout engine')).toHaveValue('neato');
  await expect(page.getByLabel('Background')).toHaveValue('white');
  await expect(page.getByRole('button', { name: '100%' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('tab', { name: 'WaveDrom' }).click();
  await expect(editor(page)).toHaveValue("{ signal: [{ name: 'saved', wave: '0101' }] }");
  await expect(page.getByLabel('Skin')).toHaveValue('narrow');
  await drawn(page);
  const saved = await page.evaluate(() => localStorage.getItem('quick-tools:diagram'));
  expect(JSON.parse(saved ?? '{}')).toMatchObject({ engine: 'neato', skin: 'narrow' });
  expect(problems).toEqual([]);
});

const HOSTILE = {
  wavedrom: `{
  signal: [
    { name: ['tspan', { onclick: 'alert(1)' },
      ['a', { 'xlink:href': 'javascript:alert(1)' }, 'js'],
      ['a', { href: 'https://evil.example/link' }, 'ext'],
      ['image', { href: 'https://evil.example/i.png', width: 10, height: 10 }],
      ['script', {}, 'alert(1)']], wave: '01' },
    { name: ['tspan', { style: 'fill:url(https://evil.example/f.svg)' }, 'css'], wave: '10' },
  ],
  head: { text: ['tspan', ['style', {}, '@import url(https://evil.example/s.css); text { fill: url(https://evil.example/t.svg) }'], 'head'] },
}`,
  dot: `digraph {
  stylesheet="https://evil.example/s.css";
  a [href="javascript:alert(1)", label="js"];
  b [URL="https://evil.example/page", image="https://evil.example/i.png", label="ext"];
  c [label=<<table><tr><td href="https://evil.example/td">html</td></tr></table>>];
  a -> b -> c [href="javascript:alert(2)"];
}`,
  mermaid: `%%{init: {"themeCSS": ".node rect { fill: url(https://evil.example/h.svg) } @import url(https://evil.example/i.css);", "htmlLabels": true, "flowchart": {"htmlLabels": true}, "securityLevel": "loose", "fontFamily": "x; background: url(https://evil.example/ff.svg)"}}%%
flowchart LR
  A["<img src=x onerror=alert(1)> js"] --> B[ext]
  click A href "javascript:alert(1)"
  click B href "https://evil.example/link"
  click A call alert(2)
`,
};

for (const [language, source] of Object.entries(HOSTILE)) {
  test(`a hostile ${language} share link draws inert and loads nothing`, async ({ page }) => {
    const { problems, external } = await watch(page, { allowCsp: true });
    const requested: string[] = [];
    page.on('request', (request) => requested.push(request.url()));
    await page.goto(`diagram/${shareHash(language, source)}`);
    await drawn(page);
    const markup = await previewMarkup(page);
    expect(unsafeParts(markup)).toEqual([]);
    const svg = await download(page, 'Download SVG');
    expect(unsafeParts(svg.bytes.toString('utf8'))).toEqual([]);
    await preview(page).click();
    await page.waitForTimeout(300);
    expect(problems).toEqual([]);
    expect(external).toEqual([]);
    expect(requested.filter((url) => url.includes('evil.example'))).toEqual([]);
  });
}

test('a share link with uses nested thousands deep shows a message at once', async ({ page }) => {
  const { problems } = await watch(page);
  const parts = Array.from(
    { length: 3000 },
    (_, index) => `['g',{id:'c${index}'},['use',{href:'#c${index + 1}'}]]`,
  ).join(',');
  const source = `{ signal: [{ name: ['tspan', ${parts}, ['g',{id:'c3000'},'x']], wave: '01' }] }`;
  expect(source.length).toBeLessThan(200 * 1024);
  const started = Date.now();
  await page.goto(`diagram/${shareHash('wavedrom', source)}`);
  await expect(errorLine(page)).toHaveText('The drawing repeats itself too deeply to show.');
  expect(Date.now() - started).toBeLessThan(10_000);
  await expect(preview(page)).toHaveCount(0);
  // The source is saved, and the next visit shows the message again.
  await page.reload();
  await expect(errorLine(page)).toHaveText('The drawing repeats itself too deeply to show.');
  await expect(preview(page)).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('a share link asking for an endless WaveDrom drawing shows a message at once', async ({
  page,
}) => {
  const { problems } = await watch(page);
  const started = Date.now();
  await page.goto(
    `diagram/${shareHash('wavedrom', "{ signal: [{ name: 'a', wave: '01', period: 1e308 }] }")}`,
  );
  await expect(errorLine(page)).toHaveText('The source asks for a drawing too large to show.');
  expect(Date.now() - started).toBeLessThan(5_000);
  expect(problems).toEqual([]);
});

test('a share link with one very long WaveDrom lane shows a message at once', async ({ page }) => {
  const { problems } = await watch(page);
  const source = `{ signal: [{ name: 'a', wave: '${'01'.repeat(95_000)}' }] }`;
  expect(source.length).toBeLessThan(200 * 1024);
  const started = Date.now();
  await page.goto(`diagram/${shareHash('wavedrom', source)}`);
  await expect(errorLine(page)).toHaveText('The source asks for a drawing too large to show.');
  expect(Date.now() - started).toBeLessThan(5_000);
  await expect(preview(page)).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('the page refuses to load anything from another host', async ({ page }) => {
  const { external } = await watch(page, { allowCsp: true });
  const refused: string[] = [];
  page.on('requestfailed', (request) => {
    if (request.failure()?.errorText === 'csp') refused.push(request.url());
  });
  await page.goto('diagram/');
  await drawn(page);
  await page.evaluate(() => {
    const image = new Image();
    image.src = 'https://evil.example/probe.png';
    document.body.append(image);
  });
  await expect.poll(() => refused).toEqual(['https://evil.example/probe.png']);
  expect(external).toEqual([]);
});

test('previews dark versions in dark mode and downloads light ones', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const { problems } = await watch(page);
  await page.goto('diagram/');
  await drawn(page);
  expect(await previewMarkup(page)).toContain('text{fill:#ffffff}');
  const wave = await download(page, 'Download SVG');
  expect(wave.bytes.toString('utf8')).not.toContain('text{fill:#ffffff}');

  await page.getByLabel('Skin').selectOption('narrow');
  await expect(output(page)).toHaveClass(/diagram-invert/);

  await page.getByRole('tab', { name: 'Graphviz' }).click();
  await drawn(page);
  const ink = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--fg').trim().toLowerCase(),
  );
  expect((await previewMarkup(page)).toLowerCase()).toContain(`stroke="${ink}"`);
  const dot = await download(page, 'Download SVG');
  expect(dot.bytes.toString('utf8')).toContain('stroke="black"');

  await page.getByRole('tab', { name: 'Mermaid' }).click();
  await drawn(page);
  const dark = await previewMarkup(page);
  const mermaid = (await download(page, 'Download SVG')).bytes.toString('utf8');
  expect(mermaid).not.toBe(dark);
  // The default theme's light node fill.
  expect(mermaid.toLowerCase()).toContain('#ececff');
  expect(dark.toLowerCase()).not.toContain('#ececff');
  expect(problems).toEqual([]);
});

/** Mermaid output with every number replaced, so text measurement does not matter. */
function mermaidShape(markup: string): string {
  return `${markup.replace(/-?\d*\.?\d+(e[-+]?\d+)?/gi, 'N').replace(/></g, '>\n<')}\n`;
}

for (const example of ['sequence diagram', 'flowchart']) {
  test(`draws the Mermaid ${example} as reviewed`, async ({ page }) => {
    await page.goto('diagram/');
    await drawn(page);
    await chooseExample(page, `Mermaid: ${example}`);
    await expect(page.getByRole('tab', { name: 'Mermaid' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect
      .poll(() => previewMarkup(page))
      .toContain(example === 'flowchart' ? 'Merge' : 'Browser');
    await drawn(page);
    const shape = mermaidShape(await previewMarkup(page));
    const file = `tests/fixtures/diagram/mermaid-${example.replace(' ', '-')}.txt`;
    if (process.env.UPDATE_DIAGRAM_FIXTURES) await writeFile(file, shape);
    expect(shape).toBe(await readFile(file, 'utf8'));
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`passes an axe check in ${colorScheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const { problems } = await watch(page);
    await page.goto('diagram/');
    await drawn(page);
    expect(await axe(page)).toEqual([]);
    await editor(page).fill('{ signal: [');
    await expect(errorLine(page)).not.toBeEmpty();
    expect(await axe(page)).toEqual([]);
    expect(problems).toEqual([]);
  });
}

test.describe('at 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('fits the screen', async ({ page }) => {
    const { problems } = await watch(page);
    await page.goto('diagram/');
    await drawn(page);
    for (const label of ['Graphviz: state machine', 'Mermaid: flowchart']) {
      await chooseExample(page, label);
      await drawn(page);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBe(0);
      const box = await preview(page).boundingBox();
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390);
    }
    // At 100% the preview scrolls inside its panel.
    await page.getByRole('button', { name: '100%' }).click();
    await expect(output(page)).toHaveAttribute('tabindex', '0');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    expect(await axe(page)).toEqual([]);
    expect(problems).toEqual([]);
  });
});
