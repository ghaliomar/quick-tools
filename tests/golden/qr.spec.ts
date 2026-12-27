import { test } from '@playwright/test';
import { captureOutputs, frames, matchFileList, matchGolden } from './harness.ts';
import { qrCases, qrEccLevels, qrMatrixFromSvg } from './qr.ts';

// Records, for each input in qr.ts and each error correction level, the payload the page
// encodes, its info line and messages, and the module matrix of the code it draws.

for (const c of qrCases) {
  test(`QR golden: ${c.id}`, async ({ page }) => {
    await captureOutputs(page);
    await page.goto('qr/');
    await page.click(`#tabs [data-tab="${c.tab}"]`);
    for (const [id, value] of Object.entries(c.fields)) {
      const field = page.locator(`#${id}`);
      if (typeof value === 'boolean') await field.setChecked(value);
      else if (await field.evaluate((el) => el.tagName === 'SELECT'))
        await field.selectOption(value);
      else await field.fill(value);
    }
    const levels: Record<string, unknown> = {};
    for (const ecc of qrEccLevels) {
      await page.click(`#ecc [data-ecc="${ecc}"]`);
      await frames(page);
      const shown = await page.evaluate(() => ({
        info: document.getElementById('info')?.textContent ?? null,
        messages: Array.from(document.querySelectorAll('#msgs li'), (li) => li.textContent),
        svg: document.querySelector('#preview svg')?.outerHTML ?? null,
        border: Number((document.getElementById('border') as HTMLInputElement).value),
      }));
      const version = /^Version (\d+)/.exec(shown.info ?? '');
      const used = /error correction ([LMQH])/.exec(shown.info ?? '');
      levels[ecc] = {
        info: shown.info,
        messages: shown.messages,
        version: version ? Number(version[1]) : null,
        eccUsed: used ? used[1] : null,
        matrix: shown.svg ? qrMatrixFromSvg(shown.svg, shown.border) : null,
      };
    }
    const payload = await page.locator('#payload').textContent();
    matchGolden(`qr/${c.id}.json`, { id: c.id, tab: c.tab, fields: c.fields, payload, levels });
  });
}

test('QR golden: no other files', () => {
  matchFileList(
    'qr',
    qrCases.map((c) => `qr/${c.id}.json`),
  );
});
