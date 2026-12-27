import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { colorTokens } from '../ui/tokens';
import { addFavicon, faviconHref, faviconSvg, pageIcons, shellIcon } from './favicon';
import { tools } from './registry';
import type { Tool } from './types';

const pagesDir = resolve(import.meta.dirname, '../../pages');
const shells = globSync('**/*.html', { cwd: pagesDir }).sort();
const read = (page: string) => readFileSync(resolve(pagesDir, page), 'utf8');

const shell = (script: string, head = '') =>
  `<html><head><title>x</title>${head}</head><body><script type="module" src="${script}"></script></body></html>`;

const tool = (id: string, icon: string): Tool => ({
  id,
  icon,
  name: id,
  path: `${id}/`,
  description: '',
  keywords: [],
  fileTypes: [],
  network: [],
  group: 'documents',
  order: 1,
  formats: [],
});

describe('faviconSvg', () => {
  it('strokes the path in on-accent over a rounded square in the light accent', () => {
    const svg = faviconSvg('M4 5h16');
    expect(svg).toContain(
      `<rect x='-2' y='-2' width='28' height='28' rx='6' fill='${colorTokens.accent.light}'/>`,
    );
    expect(svg).toContain(
      `<path d='M4 5h16' fill='none' stroke='${colorTokens['on-accent'].light}'`,
    );
    expect(svg).toContain("stroke-linecap='round' stroke-linejoin='round'");
    expect(svg).toMatch(
      /^<svg xmlns='http:\/\/www\.w3\.org\/2000\/svg' viewBox='-2 -2 28 28'>.*<\/svg>$/,
    );
  });

  it('refuses path data that could break out of the attribute', () => {
    expect(() => faviconSvg("M4 5'/><script>")).toThrow(/unexpected characters/);
  });
});

describe('faviconHref', () => {
  it('is a data URL that decodes to the SVG and has no double quotes', () => {
    const href = faviconHref('M4 5h16 M4 9.33h16');
    expect(href.startsWith('data:image/svg+xml,')).toBe(true);
    expect(href).not.toMatch(/["<>#]/);
    expect(decodeURIComponent(href.slice('data:image/svg+xml,'.length))).toBe(
      faviconSvg('M4 5h16 M4 9.33h16'),
    );
  });
});

describe('shellIcon', () => {
  const list = [tool('qr', 'M1 1h2'), tool('pdf', 'M2 2h3')];

  it('takes the icon of the tool whose folder the script is in', () => {
    expect(shellIcon(shell('/src/tools/qr/main.tsx'), 'qr', list)).toBe('M1 1h2');
    expect(shellIcon(shell('/src/tools/pdf/sign/main.tsx'), 'sign', list)).toBe('M2 2h3');
  });

  it('takes the page icon for the index and the UI demo', () => {
    expect(shellIcon(shell('/src/index/main.tsx'), 'index', list)).toBe(pageIcons['/src/index/']);
    expect(shellIcon(shell('/src/ui/demo/main.tsx'), 'ui', list)).toBe(pageIcons['/src/ui/demo/']);
  });

  it('fails for a page with no tool and no icon of its own', () => {
    expect(() => shellIcon(shell('/src/other/main.tsx'), 'other', list)).toThrow(/no tool/);
    expect(() => shellIcon(shell('/src/tools/gone/main.tsx'), 'gone', list)).toThrow(/"gone"/);
    expect(() => shellIcon('<html><head></head></html>', 'empty', list)).toThrow(/module script/);
  });

  it('fails for a page with a hand-written icon', () => {
    const html = shell('/src/tools/qr/main.tsx', '<link rel="icon" href="x.svg" />');
    expect(() => shellIcon(html, 'qr', list)).toThrow(/own icon/);
  });
});

describe('addFavicon', () => {
  it('adds one icon link at the end of the head', () => {
    const html = addFavicon(shell('/src/tools/qr/main.tsx'), 'qr', [tool('qr', 'M1 1h2')]);
    expect(html.match(/rel="icon"/g)).toHaveLength(1);
    expect(html).toContain(`<link rel="icon" href="${faviconHref('M1 1h2')}" />\n  </head>`);
  });
});

describe('page shells', () => {
  it.each(shells)('%s has a generated icon and no hand-written one', (page) => {
    expect(() => shellIcon(read(page), page, tools)).not.toThrow();
  });

  it.each(tools)("$id's page loads its code from src/tools/$id/", (t) => {
    const page = t.path.endsWith('/') ? `${t.path}index.html` : t.path;
    expect(shells).toContain(page);
    expect(read(page)).toContain(`<script type="module" src="/src/tools/${t.id}/`);
    expect(shellIcon(read(page), page, tools)).toBe(t.icon);
  });
});
