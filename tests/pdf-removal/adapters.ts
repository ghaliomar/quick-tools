import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';
import { readZip } from '../golden/pdf.ts';

// How the removed-pages tests drive a PDF Toolkit implementation. removal.spec.ts calls
// removePagesAndSave on every adapter in `adapters` and checks what comes back; the checks do
// not depend on the implementation. A new implementation of the page (issue #31) adds its own
// adapter here and leaves the checks alone.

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

const legacyFile = fileURLToPath(new URL('../../public/pdf/index.html', import.meta.url));

/** The PDF Toolkit page in public/pdf/, Arrange pages tab. */
export const legacyAdapter: RemovalAdapter = {
  name: 'legacy page',
  available: existsSync(legacyFile),
  async removePagesAndSave(page, fixture, removal) {
    await page.goto('pdf/');
    await page.setInputFiles('#file', fixture.path);
    const cards = page.locator('#grid .card');
    await expect(cards).toHaveCount(fixture.pageCount);
    await expect(page.locator('#status')).toBeEmpty();
    await expect(page.locator('#notices li')).toHaveCount(0);

    const select = async (positions: number[]) => {
      await page.keyboard.press('Escape');
      for (const at of positions) await cards.nth(at - 1).click({ modifiers: ['ControlOrMeta'] });
      await expect(page.locator('#grid .card[aria-selected="true"]')).toHaveCount(positions.length);
    };

    switch (removal.kind) {
      case 'delete':
        await select(removal.pages);
        await page.click('#delBtn');
        await expect(cards).toHaveCount(fixture.pageCount - removal.pages.length);
        return savedPdfs(page, () => page.click('#saveAll'));
      case 'extract':
        await select(removal.pages);
        return savedPdfs(page, () => page.click('#saveSel'));
      case 'split-each':
        await page.selectOption('#splitMode', 'each');
        return savedPdfs(page, () => page.click('#splitBtn'));
      case 'split-every':
        await page.selectOption('#splitMode', 'every');
        await page.fill('#everyN', String(removal.size));
        return savedPdfs(page, () => page.click('#splitBtn'));
      case 'split-ranges':
        await page.selectOption('#splitMode', 'ranges');
        await page.fill(
          '#ranges',
          removal.ranges.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', '),
        );
        return savedPdfs(page, () => page.click('#splitBtn'));
    }
  },
};

/** Every implementation the tests run against. */
export const adapters: RemovalAdapter[] = [legacyAdapter];
