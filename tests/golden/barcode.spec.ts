import { expect, test } from '@playwright/test';
import { barcodeCases } from './barcode.ts';
import {
  captureOutputs,
  downloadCount,
  frames,
  matchFileList,
  matchGolden,
  takeDownload,
} from './harness.ts';

// Records, for each input in barcode.ts at the default settings, what the page shows (info line
// and messages), what its encoder returns (value, modules, add-on), and the SVG it downloads.

declare const BarcodeCore: {
  encode(
    format: string,
    input: string,
    opts: { c39check: boolean; addon: string },
  ): Record<string, unknown>;
};

/** Modules as a string of 0 and 1; `tall` (guard bars) as one too. */
function encoding(enc: Record<string, unknown>) {
  if (enc.error) return { error: enc.error, fix: enc.fix ?? null };
  const addon = enc.addon as { s: string; bits: string } | undefined;
  return {
    value: enc.value,
    bits: enc.bits,
    tall: Array.isArray(enc.tall) ? enc.tall.map((t) => (t ? '1' : '0')).join('') : null,
    addon: addon ? { digits: addon.s, bits: addon.bits } : null,
    text: enc.text,
    upca: enc.upca ?? null,
    symbols: enc.symbols ?? null,
    dataChars: enc.dataChars ?? null,
  };
}

for (const c of barcodeCases) {
  test(`Barcode golden: ${c.id}`, async ({ page }) => {
    await captureOutputs(page);
    await page.goto('barcode/');
    await page.click(`#tabs [data-format="${c.format}"]`);
    if (c.format === 'code39') await page.setChecked('#c39check', !!c.c39check);
    if (c.format === 'itf14') await page.setChecked('#bearer', c.bearer ?? true);
    if (c.format === 'ean13' || c.format === 'upca' || c.format === 'upce')
      await page.fill('#addon', c.addon ?? '');
    await page.fill('#data', c.data);
    await frames(page);

    const shown = await page.evaluate(() => ({
      info: document.getElementById('info')?.textContent ?? null,
      pxinfo: document.getElementById('pxinfo')?.textContent ?? null,
      messages: Array.from(document.querySelectorAll('#msgs li'), (li) => ({
        cls: li.className || null,
        text: li.firstChild?.textContent ?? '',
        fix: li.querySelector('button')?.textContent ?? null,
      })),
    }));
    // The same call the page makes in update().
    const enc = await page.evaluate(
      ({ format, data, c39check, addon }) =>
        BarcodeCore.encode(format, format === 'code128' ? data : data.trim(), {
          c39check,
          addon: format === 'ean13' || format === 'upca' || format === 'upce' ? addon.trim() : '',
        }),
      { format: c.format, data: c.data, c39check: !!c.c39check, addon: c.addon ?? '' },
    );

    expect(!!enc.error, 'rejected').toBe(!!c.rejected);
    let file: string | null = null;
    if (!enc.error) {
      const n = await downloadCount(page);
      await page.click('[data-export="svg"]');
      const svg = await takeDownload(page, n);
      file = svg.name;
      matchGolden(`barcode/${c.id}.svg`, new TextDecoder().decode(svg.bytes));
    }
    matchGolden(`barcode/${c.id}.json`, {
      case: c,
      ...shown,
      encoding: encoding(enc),
      download: file,
    });
  });
}

test('Barcode golden: no other files', () => {
  const files: string[] = [];
  for (const c of barcodeCases) {
    files.push(`barcode/${c.id}.json`);
    if (!c.rejected) files.push(`barcode/${c.id}.svg`);
  }
  matchFileList('barcode', files);
});
