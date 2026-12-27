import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import { readZip } from '../golden/pdf.ts';

// How the removed-pages tests drive a PDF Toolkit implementation. removal.spec.ts calls
// removePagesAndSave on every adapter in `adapters` and checks what comes back; the checks do
// not depend on the implementation. A new implementation of the page adds its own adapter here
// and leaves the checks alone.

/**
 * Pages to drop, by their position in the original document (from 1). The kept pages stay in
 * their original order.
 */
export type Removal =
  /** Delete these pages, then save the whole document. */
  | { kind: 'delete'; pages: number[] }
  /** Save only these pages (select them, then save the selection). */
  | { kind: 'extract'; pages: number[] }
  /** Split into one PDF per page. */
  | { kind: 'split-each' }
  /** Split into PDFs of `size` pages each. */
  | { kind: 'split-every'; size: number }
  /** Split by page ranges, each [first, last], one PDF per range. */
  | { kind: 'split-ranges'; ranges: [number, number][] };

export interface FixtureFile {
  path: string;
  pageCount: number;
}

export interface SavedPdf {
  /** The file name, or for a PDF from a ZIP the ZIP's name and the entry's name. */
  name: string;
  bytes: Uint8Array;
}

export interface RemovalAdapter {
  /** Shown in test titles. */
  name: string;
  /** False when the implementation is not in the build, so its tests are skipped. */
  available: boolean;
  /**
   * Opens the fixture in the page, removes pages as `removal` says through the page's own
   * controls, saves, and returns every PDF saved: one, or the PDFs of a ZIP in the ZIP's order.
   */
  removePagesAndSave(page: Page, fixture: FixtureFile, removal: Removal): Promise<SavedPdf[]>;
}

/** Saves a download started by `click` and returns its PDFs. */
async function savedPdfs(page: Page, click: () => Promise<void>): Promise<SavedPdf[]> {
  const [download] = await Promise.all([page.waitForEvent('download'), click()]);
  const path = await download.path();
  const name = download.suggestedFilename();
  const bytes = new Uint8Array(await readFile(path));
  if (!name.endsWith('.zip')) return [{ name, bytes }];
  return readZip(bytes).map((entry) => ({ name: `${name}: ${entry.name}`, bytes: entry.bytes }));
}

/** The PDF Toolkit page (pages/pdf/index.html, code in src/tools/pdf/). */
export const pageAdapter: RemovalAdapter = {
  name: 'page',
  available: true,
  async removePagesAndSave(page, fixture, removal) {
    await page.goto('pdf/');
    await page.setInputFiles('#pdf-file', fixture.path);
    const cards = page.locator('.pdf-grid .pdf-card');
    await expect(cards).toHaveCount(fixture.pageCount);
    await expect(page.locator('.pdf-status')).toBeEmpty();
    await expect(page.locator('.pdf-notices li')).toHaveCount(0);

    const select = async (positions: number[]) => {
      await page.keyboard.press('Escape');
      for (const at of positions) await cards.nth(at - 1).click({ modifiers: ['ControlOrMeta'] });
      await expect(page.locator('.pdf-card[aria-selected="true"]')).toHaveCount(positions.length);
    };

    switch (removal.kind) {
      case 'delete':
        await select(removal.pages);
        await page.click('#pdf-delete');
        await expect(cards).toHaveCount(fixture.pageCount - removal.pages.length);
        return savedPdfs(page, () => page.click('#pdf-save-all'));
      case 'extract':
        await select(removal.pages);
        return savedPdfs(page, () => page.click('#pdf-save-selected'));
      case 'split-each':
        await page.selectOption('#pdf-split-mode', 'each');
        return savedPdfs(page, () => page.click('#pdf-split-run'));
      case 'split-every':
        await page.selectOption('#pdf-split-mode', 'every');
        await page.fill('#pdf-every', String(removal.size));
        return savedPdfs(page, () => page.click('#pdf-split-run'));
      case 'split-ranges':
        await page.selectOption('#pdf-split-mode', 'ranges');
        await page.fill(
          '#pdf-ranges',
          removal.ranges.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', '),
        );
        return savedPdfs(page, () => page.click('#pdf-split-run'));
    }
  },
};

/** Every implementation the tests run against. */
export const adapters: RemovalAdapter[] = [pageAdapter];
