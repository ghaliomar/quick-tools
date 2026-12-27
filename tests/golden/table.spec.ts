import { test, type Page } from '@playwright/test';
import { captureOutputs, copiedBy, matchFileList, matchGolden, timers } from './harness.ts';
import { tableCases, tableTabs, type LatexOptions, type TableCase } from './table.ts';

// Records, for each input in table.ts, every output format as the Copy button puts it on the
// clipboard (exact text, CRLF line ends included), plus the info line, the notes under each
// output and the settings the page picked from the input.

/**
 * Pastes over the whole input as a browser does: a paste event carrying the clipboard data,
 * then, unless the page handles it itself, the text replaces the selection and an input event
 * follows.
 */
async function paste(page: Page, data: NonNullable<TableCase['paste']>) {
  await page.evaluate(({ text, html }) => {
    const src = document.getElementById('src') as HTMLTextAreaElement;
    src.focus();
    src.select();
    const clipboardData = new DataTransfer();
    if (text) clipboardData.setData('text/plain', text);
    if (html) clipboardData.setData('text/html', html);
    const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
    if (src.dispatchEvent(event)) {
      src.setRangeText(text, src.selectionStart, src.selectionEnd, 'end');
      src.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }, data);
  await timers(page, 400); // the page updates 80 ms after the last input
}

async function latexOptions(page: Page): Promise<Required<LatexOptions>> {
  return page.evaluate(() => {
    const v = (id: string) => document.getElementById(id) as HTMLInputElement;
    return {
      style: v('texStyle').value as 'booktabs' | 'grid',
      escape: v('texEscape').checked,
      siunitx: v('texSi').checked,
      float: v('texFloat').checked,
      caption: v('texCaption').value,
      label: v('texLabel').value,
    };
  });
}

async function setLatexOptions(page: Page, o: LatexOptions) {
  if (o.style !== undefined) await page.selectOption('#texStyle', o.style);
  if (o.escape !== undefined) await page.setChecked('#texEscape', o.escape);
  if (o.siunitx !== undefined) await page.setChecked('#texSi', o.siunitx);
  if (o.float !== undefined) await page.setChecked('#texFloat', o.float);
  if (o.caption !== undefined && (await page.isVisible('#texCaption')))
    await page.fill('#texCaption', o.caption);
  if (o.label !== undefined && (await page.isVisible('#texLabel')))
    await page.fill('#texLabel', o.label);
}

async function output(page: Page, tab: string) {
  await page.click(`#tab-${tab}`);
  const text = await copiedBy(page, () => page.click('#copyBtn'));
  const note = await page.locator('#outNote').textContent();
  return { text, note };
}

/** The files a case writes, relative to tests/golden/. */
function caseFiles(c: TableCase): string[] {
  const dir = `table/${c.id}`;
  const files = [`${dir}/page.json`, ...tableTabs.map(({ ext }) => `${dir}/table.${ext}`)];
  if (!c.paste || c.paste.text) files.push(`${dir}/input.txt`);
  if (c.paste?.html) files.push(`${dir}/input.html`);
  for (const name of Object.keys(c.latexVariants ?? {})) files.push(`${dir}/table-${name}.tex`);
  return files;
}

for (const c of tableCases) {
  test(`Table golden: ${c.id}`, async ({ page }) => {
    await captureOutputs(page);
    await page.goto('table.html');
    const dir = `table/${c.id}`;
    if (c.paste) {
      await paste(page, c.paste);
      if (c.paste.text) matchGolden(`${dir}/input.txt`, c.paste.text);
      if (c.paste.html) matchGolden(`${dir}/input.html`, c.paste.html);
    } else {
      matchGolden(`${dir}/input.txt`, await page.inputValue('#src'));
    }
    if (c.mode) await page.selectOption('#mode', c.mode);
    if (c.header !== undefined) await page.setChecked('#header', c.header);

    const notes: Record<string, string | null> = {};
    for (const { tab, ext } of tableTabs) {
      const out = await output(page, tab);
      matchGolden(`${dir}/table.${ext}`, out.text);
      notes[tab] = out.note;
    }
    const latex = await latexOptions(page);
    const variantNotes: Record<string, string | null> = {};
    for (const [name, options] of Object.entries(c.latexVariants ?? {})) {
      await page.click('#tab-latex'); // the LaTeX settings show only on this tab
      await setLatexOptions(page, options);
      const out = await output(page, 'latex');
      matchGolden(`${dir}/table-${name}.tex`, out.text);
      variantNotes[name] = out.note;
      await page.click('#tab-latex');
      // Back to the settings before the variant; the caption and label can only be typed
      // while "table float" is on.
      await setLatexOptions(page, { float: true });
      await setLatexOptions(page, { caption: latex.caption, label: latex.label });
      await setLatexOptions(page, { ...latex, caption: undefined, label: undefined });
    }

    matchGolden(`${dir}/page.json`, {
      case: c,
      info: await page.locator('#info').textContent(),
      mode: await page.inputValue('#mode'),
      header: await page.isChecked('#header'),
      latex,
      notes,
      variantNotes,
    });
  });
}

test('Table golden: no other files', () => {
  matchFileList('table', tableCases.flatMap(caseFiles));
});
