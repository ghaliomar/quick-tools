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
 * clear of the rounded corners. In a dark color scheme the square takes the
 * dark `accent` and the stroke the dark `on-accent`: white on the dark accent
 * is below 4.5:1, and the dark pair is one of the token pairs checked at 4.5:1.
 */
export function faviconSvg(path: string): string {
  if (!/^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/.test(path)) {
    throw new Error(`Icon path data has unexpected characters: ${path}`);
  }
  const { accent, 'on-accent': onAccent } = colorTokens;
  return (
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='-2 -2 28 28'>" +
    `<style>@media (prefers-color-scheme: dark) { rect { fill: ${accent.dark} } path { stroke: ${onAccent.dark} } }</style>` +
    `<rect x='-2' y='-2' width='28' height='28' rx='6' fill='${accent.light}'/>` +
    `<path d='${path.trim()}' fill='none' stroke='${onAccent.light}' stroke-width='${faviconStroke}'` +
    " stroke-linecap='round' stroke-linejoin='round'/>" +
    '</svg>'
  );
}

/** The icon as a `data:` URL, escaped so it can sit in a double-quoted attribute. */
export function faviconHref(path: string): string {
  const svg = faviconSvg(path).replace(/[%#<>"{}]/g, (c) => encodeURIComponent(c));
  return `data:image/svg+xml,${svg}`;
}

/**
 * The attributes of each start tag with this name, as lowercase names with
 * their values, double-quoted, single-quoted or unquoted. An attribute without
 * a value maps to an empty string.
 */
export function tagAttributes(html: string, name: string): Map<string, string>[] {
  const tags = html.match(new RegExp(`<${name}\\b(?:"[^"]*"|'[^']*'|[^'">])*>`, 'gi')) ?? [];
  return tags.map((tag) => {
    const attrs = new Map<string, string>();
    const body = tag.slice(name.length + 1, -1);
    for (const m of body.matchAll(
      /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g,
    )) {
      const key = (m[1] ?? '').toLowerCase();
      if (!attrs.has(key)) attrs.set(key, m[2] ?? m[3] ?? m[4] ?? '');
    }
    return attrs;
  });
}

/**
 * The `rel` of a `<link>` that sets the page's favicon: one whose rel tokens
 * include `icon`, as `icon` and `shortcut icon` do. `apple-touch-icon` and
 * `mask-icon` are other tokens and are allowed.
 */
export function faviconLinkRel(html: string): string | undefined {
  return tagAttributes(html, 'link')
    .map((attrs) => attrs.get('rel'))
    .find((rel) => rel?.toLowerCase().split(/\s+/).includes('icon'));
}

/** The `src` of each module script in a page shell. */
function moduleScripts(html: string): string[] {
  return tagAttributes(html, 'script')
    .filter((attrs) => attrs.get('type')?.toLowerCase() === 'module')
    .map((attrs) => attrs.get('src'))
    .filter((src): src is string => src !== undefined);
}

/**
 * The icon path data for a page shell. A tool page loads its code from
 * `/src/tools/<id>/`, which names its tool in the registry; other pages need
 * an entry in `pageIcons`. Throws when a page has neither, has more than one
 * module script, or already has an icon link.
 */
export function shellIcon(html: string, page: string, tools: readonly Tool[]): string {
  const rel = faviconLinkRel(html);
  if (rel !== undefined) {
    throw new Error(
      `${page} has its own favicon link (rel="${rel}"); the build adds the favicon from the registry`,
    );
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
    return tool.favicon ?? tool.icon;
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
