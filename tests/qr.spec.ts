import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { encodeQr, textQr } from '../src/tools/qr/encode.ts';

// The QR Code Generator page: content types, exports, share links, saved
// state, warnings, accessibility and the narrow layout.

const fixturePath = fileURLToPath(new URL('fixtures/shared/exports.json', import.meta.url));

interface Captured {
  clipboard: string[];
  images: string[];
}

declare global {
  interface Window {
    __qr: Captured;
  }
}

/**
 * Opens the page with a clipboard that records what is written, and collects
 * console errors and uncaught exceptions.
 */
async function openQr(page: Page, path = 'qr/') {
  const problems: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(`console error: ${msg.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
  await page.addInitScript(() => {
    const captured: Captured = { clipboard: [], images: [] };
    window.__qr = captured;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          captured.clipboard.push(text);
        },
        write: async (items: ClipboardItem[]) => {
          for (const item of items) captured.images.push(...item.types);
        },
      },
    });
  });
  const response = await page.goto(path);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1, name: 'QR Code Generator' })).toBeVisible();
  return problems;
}

const caption = (page: Page) => page.locator('.ui-preview-caption');
const payload = (page: Page) => page.locator('.qr-payload pre');

async function showPayload(page: Page) {
  await page.locator('.qr-payload summary').click();
}

async function tab(page: Page, name: string) {
  await page.getByRole('tab', { name }).click();
}

/** Clicks a button and returns the downloaded file's name and bytes. */
async function grab(page: Page, name: string) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name, exact: true }).click(),
  ]);
  return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
}

/** Width, height and pixels per metre (or null) of a PNG. */
function pngInfo(png: Buffer) {
  let pixelsPerMetre: number | null = null;
  for (let at = 8; at + 12 <= png.length; at += 12 + png.readUInt32BE(at)) {
    if (png.toString('latin1', at + 4, at + 8) === 'pHYs' && png[at + 16] === 1) {
      pixelsPerMetre = png.readUInt32BE(at + 8);
    }
  }
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20), pixelsPerMetre };
}

test.describe('content types', () => {
  test('text', async ({ page }) => {
    const problems = await openQr(page);
    await page.getByLabel('Text or URL').fill('https://ghaliomar.com/quick-tools/qr/');
    await expect(caption(page)).toHaveText(
      'Version 3 · 29 × 29 modules · error correction M · 37 bytes',
    );
    await expect(page.getByRole('img', { name: 'QR code' })).toBeVisible();
    await expect(page.locator('.qr-payload')).toHaveCount(0);
    expect(problems).toEqual([]);
  });

  test('Wi-Fi', async ({ page }) => {
    const problems = await openQr(page);
    await tab(page, 'Wi-Fi');
    await page.getByLabel('Network name (SSID)').fill('Café;Net "5G"');
    await page.getByLabel('Password', { exact: true }).fill('p@ss:w,rd\\1');
    await page.getByLabel('Hidden network').check();
    await page.getByLabel('Error correction').selectOption('L');
    await showPayload(page);
    await expect(payload(page)).toHaveText(
      'WIFI:T:WPA;S:Café\\;Net \\"5G\\";P:p@ss\\:w\\,rd\\\\1;H:true;;',
    );
    await expect(caption(page)).toHaveText(
      'Version 4 · 33 × 33 modules · error correction M (raised from L at no size cost) · 56 bytes',
    );
    const password = page.getByLabel('Password', { exact: true });
    await expect(password).toHaveAttribute('type', 'password');
    await page.getByLabel('Show').check();
    await expect(password).toHaveAttribute('type', 'text');
    // The Show setting stays when switching tabs and back.
    await tab(page, 'Phone');
    await tab(page, 'Wi-Fi');
    await expect(password).toHaveAttribute('type', 'text');
    // Security has the full width of the column, so its longest option fits.
    const security = page.getByLabel('Security');
    const ssidBox = await page.getByLabel('Network name (SSID)').boundingBox();
    const securityBox = await security.boundingBox();
    expect(securityBox?.width).toBeCloseTo(ssidBox?.width ?? 0, 0);
    expect(
      await security.evaluate((el) => {
        const select = el as HTMLSelectElement;
        const probe = document.createElement('span');
        probe.style.font = getComputedStyle(select).font;
        probe.textContent = select.options[0]?.text ?? '';
        document.body.append(probe);
        const fits = probe.getBoundingClientRect().width < select.clientWidth - 40;
        probe.remove();
        return fits;
      }),
    ).toBe(true);
    await page.getByLabel('Security').selectOption('nopass');
    await expect(password).toBeDisabled();
    await expect(payload(page)).toHaveText('WIFI:T:nopass;S:Café\\;Net \\"5G\\";H:true;;');
    expect(problems).toEqual([]);
  });

  test('contact', async ({ page }) => {
    const problems = await openQr(page);
    await tab(page, 'Contact');
    await page.getByLabel('First name').fill('Ana');
    await page.getByLabel('Last name').fill('Lima, Jr.');
    await page.getByLabel('Phone').fill('+1 555 0100');
    await page.getByLabel('Email').fill('ana@example.com');
    await page.getByLabel('Organization').fill('Example; Co');
    await page.getByLabel('Job title').fill('Engineer');
    await page.getByLabel('Website').fill('https://example.com');
    await showPayload(page);
    const text = await payload(page).evaluate((el) => el.textContent);
    expect(text).toBe(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'N:Lima\\, Jr.;Ana;;;',
        'FN:Ana Lima\\, Jr.',
        'ORG:Example\\; Co',
        'TITLE:Engineer',
        'TEL;TYPE=CELL:+1 555 0100',
        'EMAIL:ana@example.com',
        'URL:https://example.com',
        'END:VCARD',
      ].join('\r\n'),
    );
    await expect(caption(page)).toContainText('error correction M');
    expect(problems).toEqual([]);
  });

  test('email', async ({ page }) => {
    const problems = await openQr(page);
    await tab(page, 'Email');
    await page.getByLabel('To').fill('someone@example.com');
    await page.getByLabel('Subject').fill('Hello & welcome');
    await page.getByLabel('Message').fill('Line one\nLine two?');
    await showPayload(page);
    await expect(payload(page)).toHaveText(
      'mailto:someone@example.com?subject=Hello%20%26%20welcome&body=Line%20one%0ALine%20two%3F',
    );
    expect(problems).toEqual([]);
  });

  test('phone', async ({ page }) => {
    const problems = await openQr(page);
    await tab(page, 'Phone');
    await page.getByLabel('Phone number').fill('+1 (555) 123-4567');
    await showPayload(page);
    await expect(payload(page)).toHaveText('tel:+15551234567');
    expect(problems).toEqual([]);
  });

  test('SMS', async ({ page }) => {
    const problems = await openQr(page);
    await tab(page, 'SMS');
    await page.getByLabel('Phone number').fill('+1 555 123 4567');
    await page.getByLabel('Message').fill('On my way: 10 min');
    await showPayload(page);
    await expect(payload(page)).toHaveText('SMSTO:+15551234567:On my way: 10 min');
    expect(problems).toEqual([]);
  });

  test('an empty form shows no code and disables the exports', async ({ page }) => {
    await openQr(page);
    await tab(page, 'Email');
    await showPayload(page);
    await expect(payload(page)).toHaveText('(nothing yet)');
    await expect(page.getByText('The code shows up here.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download PNG' })).toBeDisabled();
  });

  test('text too long for the level', async ({ page }) => {
    await openQr(page);
    await page.getByLabel('Text or URL').fill('x'.repeat(1500));
    await page.getByLabel('Error correction').selectOption('H');
    await expect(page.locator('.qr-error')).toHaveText(
      'Too much text for a QR code at level H. Shorten it, or pick a lower error correction ' +
        'level (L holds the most).',
    );
    await expect(page.getByRole('button', { name: 'SVG', exact: true })).toBeDisabled();
    await page.getByLabel('Error correction').selectOption('L');
    await expect(caption(page)).toContainText('error correction L');
  });
});

test.describe('exports', () => {
  /** The files of the old page for the same settings, recorded by tests/shared-exports.spec.ts. */
  async function fixture(name: string) {
    const { cases } = JSON.parse(await readFile(fixturePath, 'utf8')) as {
      cases: {
        name: string;
        svg: { output: string };
        pdf: { output: string };
        eps: { output: string };
      }[];
    };
    const c = cases.find((x) => x.name === name);
    if (!c) throw new Error(`no fixture ${name}`);
    return c;
  }

  test('write the same files as the old page', async ({ page }) => {
    const problems = await openQr(page);
    await page.getByLabel('Text or URL').fill('https://ghaliomar.com/quick-tools/');
    const old = await fixture('qr-url');

    const svg = await grab(page, 'SVG');
    expect(svg.name).toBe('qr-ghaliomar-com-quick-tools.svg');
    expect(svg.bytes.toString('utf8')).toBe(old.svg.output);

    const pdf = await grab(page, 'PDF');
    expect(pdf.name).toBe('qr-ghaliomar-com-quick-tools.pdf');
    expect(pdf.bytes.toString('latin1')).toBe(old.pdf.output);
    const doc = await PDFDocument.load(pdf.bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getSize()).toEqual({ width: 144, height: 144 });

    const eps = await grab(page, 'EPS');
    expect(eps.name).toBe('qr-ghaliomar-com-quick-tools.eps');
    const epsText = eps.bytes.toString('latin1');
    expect(epsText).toBe(old.eps.output);
    expect(epsText.startsWith('%!PS-Adobe-3.0 EPSF-3.0\n')).toBe(true);
    expect(epsText).toContain('%%BoundingBox: 0 0 144 144\n');
    expect(epsText.endsWith('showpage\n%%EOF\n')).toBe(true);

    const png = await grab(page, 'Download PNG');
    expect(png.name).toBe('qr-ghaliomar-com-quick-tools.png');
    expect(pngInfo(png.bytes)).toEqual({ width: 1036, height: 1036, pixelsPerMetre: null });
    await expect(page.getByText('The file is 1036 px, 28 px per module.')).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('follow the size, colors and print settings', async ({ page }) => {
    await openQr(page);
    await page.getByLabel('Text or URL').fill('Hello, world');
    await page.getByLabel('Error correction').selectOption('H');
    await page.getByLabel('Quiet zone').fill('2');
    await page.getByLabel('Foreground', { exact: true }).fill('#1a2b3c');
    await page.getByLabel('Transparent background').check();
    await page.getByLabel('PNG size').selectOption('256');
    await page.getByLabel('Print size').fill('5');
    await page.getByLabel('Unit').selectOption('cm');
    const old = await fixture('qr-transparent');
    expect((await grab(page, 'SVG')).bytes.toString('utf8')).toBe(old.svg.output);
    expect((await grab(page, 'PDF')).bytes.toString('latin1')).toBe(old.pdf.output);
    expect((await grab(page, 'EPS')).bytes.toString('latin1')).toBe(old.eps.output);
    const png = await grab(page, 'Download PNG');
    expect(pngInfo(png.bytes)).toEqual({ width: 261, height: 261, pixelsPerMetre: null });
  });

  test('copy the image', async ({ page }) => {
    await openQr(page);
    await page.getByLabel('Text or URL').fill('Copy me');
    await page.getByRole('button', { name: 'Copy image' }).click();
    await expect(page.getByRole('status')).toHaveText('Image copied');
    expect(await page.evaluate(() => window.__qr.images)).toEqual(['image/png']);
  });

  test('text output, for light and dark backgrounds', async ({ page }) => {
    const problems = await openQr(page);
    await page.getByLabel('Text or URL').fill('Hello');
    const toggle = page.getByRole('button', { name: 'Text', exact: true });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const result = encodeQr('Hello', 'M');
    if (!result.ok) throw new Error(result.message);
    const light = textQr(result.symbol, 4, false);
    const pre = page.locator('.qr-text');
    expect(await pre.evaluate((el) => el.textContent)).toBe(light);
    await expect(pre).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(pre).toHaveCSS('color', 'rgb(0, 0, 0)');

    await page.getByRole('button', { name: 'Copy text' }).click();
    await expect(page.getByRole('status')).toHaveText('Text QR code copied');

    await page.getByLabel('For dark backgrounds').check();
    const dark = textQr(result.symbol, 4, true);
    expect(await pre.evaluate((el) => el.textContent)).toBe(dark);
    await expect(pre).toHaveCSS('background-color', 'rgb(0, 0, 0)');
    await page.getByRole('button', { name: 'Copy text' }).click();
    expect(await page.evaluate(() => window.__qr.clipboard)).toEqual([light, dark]);

    await toggle.click();
    await expect(page.locator('.qr-textout')).toBeHidden();
    expect(problems).toEqual([]);
  });
});

test.describe('share links', () => {
  test('round trip', async ({ page }) => {
    const problems = await openQr(page);
    const text = 'https://example.com/?q=a&b=c#frag ü 100%';
    await page.getByLabel('Text or URL').fill(text);
    await page.getByRole('button', { name: 'Copy share link' }).click();
    await expect(page.getByRole('status')).toHaveText('Share link copied');
    const [link] = await page.evaluate(() => window.__qr.clipboard);
    expect(link).toMatch(/\/quick-tools\/qr\/#text=/);
    expect(new URL(link ?? '').hash).toBe('#text=' + encodeURIComponent(text));

    // Another visit with different saved text: the link wins and leaves the address bar.
    await page.getByLabel('Text or URL').fill('saved');
    await page.goto('about:blank');
    await page.goto(link ?? '');
    await expect(page.getByLabel('Text or URL')).toHaveValue(text);
    expect(new URL(page.url()).hash).toBe('');
    expect(problems).toEqual([]);
  });

  test('a raw & in #text= is part of the text', async ({ page }) => {
    await openQr(page, 'qr/#text=a&b=c%20d');
    await expect(page.getByLabel('Text or URL')).toHaveValue('a&b=c d');
  });

  test('switches to the Text tab', async ({ page }) => {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('seeded')) {
        sessionStorage.setItem('seeded', '1');
        localStorage.setItem(
          'quick-tools:qr',
          JSON.stringify({ tab: 'sms', ecc: 'M', fields: {} }),
        );
      }
    });
    await openQr(page, 'qr/#text=shared');
    await expect(page.getByRole('tab', { name: 'Text' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByLabel('Text or URL')).toHaveValue('shared');
  });

  for (const hash of ['#text', '#foo=1&text=abc']) {
    test(`ignores ${hash}`, async ({ page }) => {
      await page.addInitScript(() => {
        if (sessionStorage.getItem('seeded')) return;
        sessionStorage.setItem('seeded', '1');
        localStorage.setItem(
          'quick-tools:qr',
          JSON.stringify({ tab: 'phone', ecc: 'M', fields: { text: 'saved' } }),
        );
      });
      await openQr(page, 'qr/' + hash);
      await expect(page.getByRole('tab', { name: 'Phone' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await tab(page, 'Text');
      await expect(page.getByLabel('Text or URL')).toHaveValue('saved');
      expect(new URL(page.url()).hash).toBe(hash);
    });
  }

  test('is offered on the Text tab only', async ({ page }) => {
    await openQr(page);
    await expect(page.getByRole('button', { name: 'Copy share link' })).toBeVisible();
    await tab(page, 'Wi-Fi');
    await expect(page.getByRole('button', { name: 'Copy share link' })).toHaveCount(0);
  });

  test('says when there is nothing to share', async ({ page }) => {
    await openQr(page);
    await page.getByRole('button', { name: 'Copy share link' }).click();
    await expect(page.getByRole('status')).toHaveText('Nothing to share');
  });
});

test.describe('saved state', () => {
  test('survives a reload, without the Wi-Fi password', async ({ page }) => {
    const problems = await openQr(page);
    await tab(page, 'Wi-Fi');
    await page.getByLabel('Network name (SSID)').fill('Home');
    await page.getByLabel('Password', { exact: true }).fill('secret');
    await page.getByLabel('Error correction').selectOption('Q');
    await page.getByLabel('Quiet zone').fill('3');
    await page.getByLabel('Background', { exact: true }).fill('#ffeecc');
    await page.getByLabel('PNG size').selectOption('2048');
    await page.getByLabel('Unit').selectOption('mm');
    await page.getByLabel('Print size').fill('40');
    await page.getByLabel('Print size').press('Tab');

    // The page saves after it renders the change.
    const stored = () => page.evaluate(() => localStorage.getItem('quick-tools:qr') ?? '{}');
    await expect
      .poll(async () => JSON.parse(await stored()))
      .toMatchObject({
        tab: 'wifi',
        ecc: 'Q',
        fields: {
          ssid: 'Home',
          border: '3',
          bg: '#ffeecc',
          px: '2048',
          printsize: '40',
          printunit: 'mm',
        },
      });
    expect(await stored()).not.toContain('secret');

    await page.reload();
    await expect(page.getByRole('tab', { name: 'Wi-Fi' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByLabel('Network name (SSID)')).toHaveValue('Home');
    await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
    await expect(page.getByLabel('Error correction')).toHaveValue('Q');
    await expect(page.getByLabel('Quiet zone')).toHaveValue('3');
    await expect(page.getByLabel('Background', { exact: true })).toHaveValue('#ffeecc');
    await expect(page.getByLabel('PNG size')).toHaveValue('2048');
    await expect(page.getByLabel('Print size')).toHaveValue('40');
    await expect(page.getByLabel('Unit')).toHaveValue('mm');
    expect(problems).toEqual([]);
  });

  test('reads what the old page saved', async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem(
        'quick-tools:qr',
        JSON.stringify({
          tab: 'phone',
          ecc: 'H',
          fields: { tel: '+1 555 0100', border: '6', fg: '#003366', textdark: true },
        }),
      );
    });
    await openQr(page);
    await expect(page.getByRole('tab', { name: 'Phone' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByLabel('Phone number')).toHaveValue('+1 555 0100');
    await expect(page.getByLabel('Error correction')).toHaveValue('H');
    await expect(page.getByLabel('Quiet zone')).toHaveValue('6');
    await expect(page.getByLabel('Foreground', { exact: true })).toHaveValue('#003366');
  });
});

test.describe('warnings', () => {
  /** The warning line of a field, which describes it without marking it invalid. */
  async function expectWarning(page: Page, field: ReturnType<Page['getByLabel']>, text: string) {
    const id = await field.getAttribute('id');
    const line = page.locator(`#${id}-warning`);
    await expect(line).toHaveText(text);
    await expect(line).toHaveClass(/ui-warning/);
    await expect(line.locator('svg')).toBeVisible();
    expect(await field.getAttribute('aria-describedby')).toContain(`${id}-warning`);
    await expect(field).not.toHaveAttribute('aria-invalid', 'true');
  }

  test('low contrast and light on dark', async ({ page }) => {
    await openQr(page);
    await page.getByLabel('Text or URL').fill('Contrast');
    const fg = page.getByLabel('Foreground', { exact: true });
    const bg = page.getByLabel('Background', { exact: true });
    await fg.fill('#777777');
    await bg.fill('#888888');
    await expectWarning(page, bg, 'Low contrast (1.3:1). Use at least 3:1, ideally much more.');

    await page.getByRole('button', { name: 'Swap colors' }).click();
    await expect(fg).toHaveValue('#888888');
    await expectWarning(page, fg, 'Some apps cannot read light codes on a dark background.');

    await page.getByRole('button', { name: 'Black on white' }).click();
    await expect(fg).toHaveValue('#000000');
    await expect(page.locator('.ui-warning:not(:empty)')).toHaveCount(0);
  });

  test('just above and just below 3:1', async ({ page }) => {
    await openQr(page);
    await page.getByLabel('Text or URL').fill('Threshold');
    const fg = page.getByLabel('Foreground', { exact: true });
    const bg = page.getByLabel('Background', { exact: true });
    await fg.fill('#949494');
    await expect(page.locator('.ui-warning:not(:empty)')).toHaveCount(0);
    await fg.fill('#959595');
    await expectWarning(page, bg, 'Low contrast (3.0:1). Use at least 3:1, ideally much more.');
  });

  test('narrow quiet zone', async ({ page }) => {
    await openQr(page);
    await page.getByLabel('Text or URL').fill('Quiet');
    const border = page.getByLabel('Quiet zone');
    await border.fill('0');
    await expectWarning(
      page,
      border,
      'No quiet zone. Leave a blank margin around the code wherever it goes.',
    );
    await border.fill('2');
    await expectWarning(page, border, 'The standard is 4 modules; some readers need it.');
  });
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} mode`, () => {
    test.use({ colorScheme });

    test('passes an axe check', async ({ page }) => {
      const problems = await openQr(page);
      await page.getByLabel('Text or URL').fill('https://example.com');
      await page.getByRole('button', { name: 'Text', exact: true }).click();
      await page.getByLabel('Quiet zone').fill('2');
      const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
      let results = await new AxeBuilder({ page }).withTags(tags).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

      await tab(page, 'Wi-Fi');
      await page.getByLabel('Network name (SSID)').fill('Home');
      await showPayload(page);
      results = await new AxeBuilder({ page }).withTags(tags).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
      expect(problems).toEqual([]);
    });
  });
}

test('works at 390 px wide', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const problems = await openQr(page);
  await page.getByLabel('Text or URL').fill('https://ghaliomar.com/quick-tools/qr/');
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  for (const name of ['Text', 'Wi-Fi', 'Contact', 'Email', 'Phone', 'SMS']) {
    await tab(page, name);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, name).toBeLessThanOrEqual(0);
  }
  await tab(page, 'Text');
  const box = await page.getByRole('img', { name: 'QR code' }).boundingBox();
  expect(box?.width).toBeGreaterThan(200);
  // On narrow screens no field takes focus on load, so no keyboard opens.
  await page.reload();
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  expect(problems).toEqual([]);
});

test('focuses the first field on wide screens', async ({ page }) => {
  await openQr(page);
  await expect(page.getByLabel('Text or URL')).toBeFocused();
});
