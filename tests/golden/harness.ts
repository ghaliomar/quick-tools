import { expect, type Page } from '@playwright/test';
import {
  jsonText,
  listGolden,
  readGolden,
  readGoldenBytes,
  removeGolden,
  updating,
  viaJson,
  writeGolden,
} from './files.ts';

// Playwright helpers shared by the golden specs: capturing what a page downloads or copies,
// waiting for its updates, and comparing results with the golden files (or rewriting them
// under `npm run golden`).

declare global {
  interface Window {
    __golden: {
      downloads: { name: string; blob: Blob }[];
      clipboard: string[];
    };
  }
}

/**
 * Records downloads and clipboard writes instead of performing them. A download is a click on
 * an `<a download>` whose href came from `URL.createObjectURL`; the blob is kept so its bytes can
 * be read back. Call before the first `page.goto`.
 */
export async function captureOutputs(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const captured: Window['__golden'] = { downloads: [], clipboard: [] };
    window.__golden = captured;
    const blobs = new Map<string, Blob>();
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (obj: Blob | MediaSource) => {
      const url = create(obj);
      if (obj instanceof Blob) blobs.set(url, obj);
      return url;
    };
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      const blob = blobs.get(this.href);
      if (this.download && blob) captured.downloads.push({ name: this.download, blob });
      else click.call(this);
    };
    if (navigator.clipboard) {
      Object.defineProperty(navigator.clipboard, 'writeText', {
        value: async (text: string) => {
          captured.clipboard.push(text);
        },
      });
    }
  });
}

/** Waits for the next downloads after `count` already taken; returns name and bytes. */
export async function takeDownload(
  page: Page,
  count: number,
): Promise<{ name: string; bytes: Uint8Array }> {
  await page.waitForFunction((n) => window.__golden.downloads.length > n, count);
  const { name, base64 } = await page.evaluate(async (n) => {
    const d = window.__golden.downloads[n];
    if (!d) throw new Error(`no download ${n}`);
    const bytes = new Uint8Array(await d.blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000)
      bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { name: d.name, base64: btoa(bin) };
  }, count);
  return { name, bytes: new Uint8Array(Buffer.from(base64, 'base64')) };
}

/** Number of downloads so far. */
export function downloadCount(page: Page): Promise<number> {
  return page.evaluate(() => window.__golden.downloads.length);
}

/** Runs `action`, then returns the text it put on the clipboard. */
export async function copiedBy(page: Page, action: () => Promise<void>): Promise<string> {
  const before = await page.evaluate(() => window.__golden.clipboard.length);
  await action();
  await page.waitForFunction((n) => window.__golden.clipboard.length > n, before);
  return page.evaluate((n) => window.__golden.clipboard[n] ?? '', before);
}

/** Waits for two animation frames, so updates scheduled with requestAnimationFrame have run. */
export function frames(page: Page): Promise<void> {
  return page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

/** Waits for timers the page has already set for up to `ms` milliseconds to fire. */
export function timers(page: Page, ms: number): Promise<void> {
  return page.evaluate((t) => new Promise<void>((resolve) => setTimeout(resolve, t)), ms);
}

/**
 * Compares `actual` with the golden file at `path` (relative to tests/golden/), or writes it
 * under `npm run golden`. A string or byte array is compared exactly; any other value is
 * stored as JSON and compared as a value.
 */
export function matchGolden(path: string, actual: unknown): void {
  const exact = typeof actual === 'string' || actual instanceof Uint8Array;
  if (updating) {
    writeGolden(path, exact ? actual : jsonText(actual));
    return;
  }
  if (typeof actual === 'string') expect(actual, path).toBe(readGolden(path));
  else if (actual instanceof Uint8Array)
    expect(Buffer.from(actual).equals(readGoldenBytes(path)), path).toBe(true);
  else expect(viaJson(actual), path).toEqual(JSON.parse(readGolden(path)));
}

/**
 * Checks that tests/golden/<dir>/ holds exactly the `expected` files (paths relative to
 * tests/golden/). Under `npm run golden`, files that are no longer produced are deleted.
 */
export function matchFileList(dir: string, expected: string[]): void {
  const present = listGolden(dir);
  if (updating) {
    for (const path of present) if (!expected.includes(path)) removeGolden(path);
    return;
  }
  expect(present, `files in tests/golden/${dir}/`).toEqual([...expected].sort());
}
