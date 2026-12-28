import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from '../shared/color';
import { colorTokens } from '../ui/tokens';
import {
  addFavicon,
  faviconHref,
  faviconLinkRel,
  faviconSvg,
  pageIcons,
  shellIcon,
  tagAttributes,
} from './favicon';
import { tools } from './registry';
import type { Tool } from './types';

const pagesDir = resolve(import.meta.dirname, '../../pages');
const shells = globSync('**/*.html', { cwd: pagesDir }).sort();
const read = (page: string) => readFileSync(resolve(pagesDir, page), 'utf8');

const shell = (script: string, head = '') =>
  `<html><head><title>x</title>${head}</head><body><script type="module" src="${script}"></script></body></html>`;

const tool = (id: string, icon: string, favicon?: string): Tool => ({
  id,
  icon,
  ...(favicon !== undefined && { favicon }),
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

  it('switches to the dark accent and the dark on-accent in a dark color scheme', () => {
    const { accent, 'on-accent': onAccent } = colorTokens;
    expect(faviconSvg('M4 5h16')).toContain(
      `<style>@media (prefers-color-scheme: dark) { rect { fill: ${accent.dark} } path { stroke: ${onAccent.dark} } }</style>`,
    );
  });

  it('keeps the stroke at 4.5:1 or more against the square in both schemes', () => {
    const { accent, 'on-accent': onAccent } = colorTokens;
    expect(contrastRatio(onAccent.light, accent.light)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(onAccent.dark, accent.dark)).toBeGreaterThanOrEqual(4.5);
    // White on the dark accent would not reach 4.5:1, so the dark stroke changes too.
    expect(contrastRatio('#ffffff', accent.dark)).toBeLessThan(4.5);
  });

  it('refuses path data that could break out of the attribute', () => {
    expect(() => faviconSvg("M4 5'/><script>")).toThrow(/unexpected characters/);
  });
});

describe('faviconHref', () => {
  it('is a data URL that decodes to the SVG and has no double quotes', () => {
    const href = faviconHref('M4 5h16 M4 9.33h16');
    expect(href.startsWith('data:image/svg+xml,')).toBe(true);
    expect(href).not.toMatch(/["<>#{}]/);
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

  it('takes the favicon drawing of a tool that has one', () => {
    const withFavicon = [tool('ocr', 'M1 1h2', 'M3 3h4')];
    expect(shellIcon(shell('/src/tools/ocr/main.tsx'), 'ocr', withFavicon)).toBe('M3 3h4');
  });

  it.each([
    '<link rel="icon" href="x.svg" />',
    "<link rel='icon' href='x.svg'>",
    '<link rel=icon href=x.svg>',
    '<link href="x.ico" rel="shortcut icon">',
    '<LINK REL="Shortcut Icon" HREF="x.ico">',
    '<link rel="alternate icon" type="image/png" href="x.png">',
  ])('fails for a page with a hand-written favicon: %s', (link) => {
    const html = shell('/src/tools/qr/main.tsx', link);
    expect(() => shellIcon(html, 'qr', list)).toThrow(/own favicon link \(rel="[^"]+"\)/);
  });

  it.each([
    '<link rel="apple-touch-icon" href="touch.png">',
    '<link rel="mask-icon" href="mask.svg" color="#000">',
    '<link rel="stylesheet" href="icon.css">',
    '<link rel="preload" href="icons.woff2" data-x="rel=icon">',
  ])('allows other links: %s', (link) => {
    const html = shell('/src/tools/qr/main.tsx', link);
    expect(shellIcon(html, 'qr', list)).toBe('M1 1h2');
  });
});

describe('tagAttributes and faviconLinkRel', () => {
  it('reads double-quoted, single-quoted, unquoted and empty attributes', () => {
    const [attrs] = tagAttributes(
      `<link REL='shortcut icon' href=a.ico data-x="1 > 0" hidden>`,
      'link',
    );
    expect(Object.fromEntries(attrs ?? [])).toEqual({
      rel: 'shortcut icon',
      href: 'a.ico',
      'data-x': '1 > 0',
      hidden: '',
    });
  });

  it('finds only rel values whose tokens include icon', () => {
    expect(faviconLinkRel('<link rel="shortcut icon" href="x">')).toBe('shortcut icon');
    expect(faviconLinkRel('<link rel="apple-touch-icon" href="x">')).toBeUndefined();
    expect(faviconLinkRel('<link rel="icons" href="x">')).toBeUndefined();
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
    expect(shellIcon(read(page), page, tools)).toBe(t.favicon ?? t.icon);
  });
});
