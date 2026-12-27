import { expect, test, type Page } from '@playwright/test';
import { diffCases, readDiffRows, type DiffSide } from './diff.ts';
import {
  captureOutputs,
  copiedBy,
  downloadCount,
  matchFileList,
  matchGolden,
  takeDownload,
  timers,
} from './harness.ts';

// Records, for each text pair in diff.ts, the summary and note, the side-by-side and unified
// result tables, and the .patch file the page downloads (its name and exact text).

/** Counts the comparison workers still running, so a test can wait for the last result. */
async function countWorkers(page: Page) {
  await page.addInitScript(() => {
    let running = 0;
    const Base = window.Worker;
    (window as unknown as { __workers: () => number }).__workers = () => running;
    window.Worker = class extends Base {
      #done = false;
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        running++;
      }
      override terminate() {
        if (!this.#done) running--;
        this.#done = true;
        super.terminate();
      }
    };
  });
}

async function enter(page: Page, side: 'a' | 'b', s: DiffSide) {
  if (s.file) {
    const chooser = page.waitForEvent('filechooser');
    await page.click(`[data-open="${side}"]`);
    await (
      await chooser
    ).setFiles({ name: s.file, mimeType: 'text/plain', buffer: Buffer.from(s.text, 'utf8') });
    // The name shows once the file is read.
    await expect(page.locator(side === 'a' ? '#nameA' : '#nameB')).toContainText(s.file);
  } else {
    await page.fill(side === 'a' ? '#textA' : '#textB', s.text);
  }
}

for (const c of diffCases) {
  test(`Diff golden: ${c.id}`, async ({ page }) => {
    await captureOutputs(page);
    await countWorkers(page);
    await page.goto('diff/');
    const o = c.options ?? {};
    await page.selectOption('#inline', o.inline ?? 'words');
    await page.selectOption('#context', o.context ?? '3');
    await page.setChecked('#ignWs', !!o.ignoreWhitespace);
    await page.setChecked('#ignCase', !!o.ignoreCase);
    await page.setChecked('#ignBlank', !!o.ignoreBlankLines);
    // Files first: opening one compares at once, typing waits 250 ms for more input.
    for (const side of [c.a.file ? 'a' : 'b', c.a.file ? 'b' : 'a'] as const)
      await enter(page, side, c[side]);
    // By then the last comparison has started (typing schedules it 250 ms later); it is done
    // when its worker has answered and been stopped.
    await timers(page, 300);
    await page.waitForFunction(
      () => (window as unknown as { __workers: () => number }).__workers() === 0,
    );
    await expect(page.locator('#summary')).not.toBeEmpty();

    await page.click('[data-view="sbs"]');
    const sideBySide = await readDiffRows(page);
    await page.click('[data-view="uni"]');
    const unified = await readDiffRows(page);
    const shown = {
      summary: await page.locator('#summary').textContent(),
      note: await page.locator('#note').textContent(),
    };

    let patch: string | null = null;
    if (await page.isEnabled('#dlPatch')) {
      const n = await downloadCount(page);
      await page.click('#dlPatch');
      const file = await takeDownload(page, n);
      patch = file.name;
      const text = new TextDecoder().decode(file.bytes);
      expect(await copiedBy(page, () => page.click('#copyPatch')), 'copied patch').toBe(text);
      matchGolden(`diff/${c.id}.patch`, text);
    }
    matchGolden(`diff/${c.id}.json`, { case: c, ...shown, patch, sideBySide, unified });
  });
}

test('Diff golden: no other files', () => {
  matchFileList(
    'diff',
    diffCases.flatMap((c) => {
      const files = [`diff/${c.id}.json`];
      if (c.a.text !== c.b.text) files.push(`diff/${c.id}.patch`);
      return files;
    }),
  );
});
