import { colorTokens } from '../ui/tokens.ts';
import type { Tool } from './types';

/**
 * Icons of the pages that are not tools, keyed by the folder of the page's
 * module script. Path data on the same 24 by 24 grid as a tool's `icon`.
 */
export const pageIcons: Readonly<Record<string, string>> = {
  // The index: a lightning bolt.
  '/src/index/': 'M13 3 5 13.5h6L10 21l8-10.5h-6z',
  // The UI components demo: two sliders.
  '/src/ui/demo/': 'M4 8h16 M4 16h16 M9 5v6 M15 13v6',
};

/** Stroke width of the icon path, in grid units. At 16 px the line is about 1.2 px wide. */
export const faviconStroke = 2.2;

/**
 * SVG markup of a page icon: the path data stroked in the light `on-accent`
 * color over a rounded square in the light `accent` color. The square is 28
 * units wide around the 24 unit grid, so strokes near the grid's edge stay
 * clear of the rounded corners.
 */
export function faviconSvg(path: string): string {
  if (!/^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/.test(path)) {
    throw new Error(`Icon path data has unexpected characters: ${path}`);
  }
  const { accent, 'on-accent': onAccent } = colorTokens;
  return (
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='-2 -2 28 28'>" +
    `<rect x='-2' y='-2' width='28' height='28' rx='6' fill='${accent.light}'/>` +
    `<path d='${path.trim()}' fill='none' stroke='${onAccent.light}' stroke-width='${faviconStroke}'` +
    " stroke-linecap='round' stroke-linejoin='round'/>" +
    '</svg>'
  );
}

/** The icon as a `data:` URL, escaped so it can sit in a double-quoted attribute. */
export function faviconHref(path: string): string {
  const svg = faviconSvg(path).replace(/[%#<>"]/g, (c) => encodeURIComponent(c));
  return `data:image/svg+xml,${svg}`;
}

/** The `src` of each module script in a page shell. */
function moduleScripts(html: string): string[] {
  const scripts = html.match(/<script\b[^>]*>/g) ?? [];
  return scripts
    .filter((tag) => /\btype="module"/.test(tag))
    .map((tag) => /\bsrc="([^"]+)"/.exec(tag)?.[1])
    .filter((src): src is string => src !== undefined);
}

/**
 * The icon path data for a page shell. A tool page loads its code from
 * `/src/tools/<id>/`, which names its tool in the registry; other pages need
 * an entry in `pageIcons`. Throws when a page has neither, has more than one
 * module script, or already has an icon link.
 */
export function shellIcon(html: string, page: string, tools: readonly Tool[]): string {
  if (/<link\b[^>]*\brel="[^"]*\bicon\b/i.test(html)) {
    throw new Error(`${page} has its own icon link; the build adds it from the registry`);
  }
  const scripts = moduleScripts(html);
  const [script] = scripts;
  if (scripts.length !== 1 || script === undefined) {
    throw new Error(`${page} needs exactly one module script to find its icon`);
  }
  const id = /^\/src\/tools\/([^/]+)\//.exec(script)?.[1];
  if (id !== undefined) {
    const tool = tools.find((candidate) => candidate.id === id);
    if (!tool) throw new Error(`${page} loads ${script}, but no tool has the id "${id}"`);
    return tool.icon;
  }
  const own = Object.entries(pageIcons).find(([folder]) => script.startsWith(folder));
  if (!own) throw new Error(`${page} loads ${script}, which is no tool and has no icon`);
  return own[1];
}

/** The page shell with its icon link added at the end of `<head>`. */
export function addFavicon(html: string, page: string, tools: readonly Tool[]): string {
  if (!html.includes('</head>')) throw new Error(`${page} has no </head>`);
  const link = `<link rel="icon" href="${faviconHref(shellIcon(html, page, tools))}" />`;
  return html.replace('</head>', () => `  ${link}\n  </head>`);
}
