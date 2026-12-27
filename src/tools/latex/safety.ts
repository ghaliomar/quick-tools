// Checks on MathJax's output before it goes into the page or a file.
//
// The color package passes color values through as they are, so
// \color{url(https://...)} or \mmlToken with mathcolor="url(...)" ends up in
// a fill, stroke or style attribute. In the page that makes the browser fetch
// the URL, and it would be copied into exported files. Colors are therefore
// checked against a list of plain forms, and other attributes may only use
// the functions MathJax itself writes (transforms, and rgb() in styles).

export const URL_ERROR = 'A color cannot be a URL';
export const COLOR_ERROR = 'Unsupported color';
export const STYLE_ERROR = 'Unsupported style';
export const ESCAPE_ERROR = 'A color cannot contain a backslash';
export const LINK_ERROR = 'Links are not supported';

// CSS functions that load a resource.
const LOADS = /url\s*\(|image(-set)?\s*\(|cross-fade\s*\(|element\s*\(|@import/i;

const NUMBER = String.raw`\s*[\d.]+%?\s*`;

/** `#hex`, a color name or keyword (red, none, currentColor), or rgb()/rgba(). */
const COLOR = new RegExp(
  String.raw`^\s*(#[0-9a-f]{3,8}|[a-z]+|rgba?\(${NUMBER}(,${NUMBER}){2,3}\))\s*$`,
  'i',
);

/** Attributes whose whole value is a color. */
const COLOR_ATTRIBUTES = new Set(['fill', 'stroke', 'color', 'stop-color', 'flood-color']);

/** Style properties whose value is a color. */
const COLOR_PROPERTY = /^\s*(color|fill|stroke|background(-color)?)\s*$/i;

/** Functions allowed outside colors: SVG transforms, and colors in a border style. */
const FUNCTIONS = new Set([
  'translate',
  'scale',
  'matrix',
  'rotate',
  'skewx',
  'skewy',
  'rgb',
  'rgba',
]);

function colorProblem(value: string): string | null {
  if (COLOR.test(value)) return null;
  return /url/i.test(value) ? URL_ERROR : COLOR_ERROR;
}

function functionProblem(value: string): string | null {
  if (value.includes('/*')) return /url/i.test(value) ? URL_ERROR : STYLE_ERROR;
  for (const [, name = ''] of value.matchAll(/([a-z-]*)\s*\(/gi)) {
    if (!FUNCTIONS.has(name.toLowerCase())) return /url/i.test(value) ? URL_ERROR : STYLE_ERROR;
  }
  return null;
}

function styleProblem(style: string): string | null {
  for (const declaration of style.split(';')) {
    const colon = declaration.indexOf(':');
    if (colon === -1) {
      if (declaration.trim()) return STYLE_ERROR;
      continue;
    }
    const property = declaration.slice(0, colon);
    const value = declaration.slice(colon + 1);
    const problem = COLOR_PROPERTY.test(property) ? colorProblem(value) : functionProblem(value);
    if (problem) return problem;
  }
  return null;
}

/**
 * The reason MathJax's output is unsafe to show, or null when it is fine.
 * data-* attributes hold notes such as the TeX source and are not checked;
 * they are not read as CSS. Backslashes are refused because CSS escapes
 * could spell out url( in other ways.
 */
export function unsafeValue(root: Element): string | null {
  for (const element of [root, ...root.querySelectorAll('*')]) {
    for (const { name, value } of [...element.attributes]) {
      if (name.startsWith('data-')) continue;
      if (name === 'href' || name.endsWith(':href')) return LINK_ERROR;
      if (LOADS.test(value)) return URL_ERROR;
      if (value.includes('\\')) return ESCAPE_ERROR;
      const problem = COLOR_ATTRIBUTES.has(name)
        ? colorProblem(value)
        : name === 'style'
          ? styleProblem(value)
          : functionProblem(value);
      if (problem) return problem;
    }
  }
  return null;
}
