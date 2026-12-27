// Checks on MathJax's output before it goes into the page or a file.
//
// The color package passes color values through as they are, so
// \color{url(https://...)} or \mmlToken with mathcolor="url(...)" ends up in
// a fill, stroke or style attribute. In the page that makes the browser fetch
// the URL, and it would be copied into exported files. Such output is
// refused instead.

export const URL_ERROR = 'A color cannot be a URL';
export const ESCAPE_ERROR = 'A color cannot contain a backslash';
export const LINK_ERROR = 'Links are not supported';

// CSS functions that load a resource.
const LOADS = /url\s*\(|image(-set)?\s*\(|cross-fade\s*\(|element\s*\(|@import/i;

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
    }
  }
  return null;
}
