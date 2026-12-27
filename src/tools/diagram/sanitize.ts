// Cleans the SVG that WaveDrom, Graphviz and Mermaid draw before it reaches the
// page or a file. A share link can carry any source, and each library passes
// some of it into the SVG (labels, colors, links, CSS), so the output is
// treated as untrusted.
//
// DOMPurify (SVG profile) removes scripts, event attributes and elements that
// are not SVG. On top of that:
// - foreignObject, image and feImage are removed: no HTML, and no pictures
//   loaded from anywhere.
// - href and xlink:href may only point into the document (`#id`).
// - CSS in style elements and attributes, and presentation attributes, may
//   only use url(#id). @import, @font-face, image-set() and the like are
//   removed, and so is CSS with backslash escapes, which could spell any of
//   these another way.
// `externalReference` checks the result once more, and the page refuses to
// show an SVG that fails it.

import DOMPurify, { type Config, type UponSanitizeAttributeHookEvent } from 'dompurify';
import { DiagramError } from './errors';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Elements removed on top of DOMPurify's own rules. */
const FORBIDDEN = new Set(['foreignobject', 'image', 'feimage', 'script', 'iframe']);

const URL_CALL = /url\s*\(\s*(['"]?)([^'")]*)/gi;
const LOADING_CALL =
  /(^|[^a-z0-9_-])(-webkit-image-set|image-set|image|cross-fade|element|src)\s*\(/i;
const AT_RULE = /@(import|font-face|namespace)/i;

/** Why a piece of CSS could load something, or null when it cannot. */
export function cssProblem(css: string): string | null {
  if (css.includes('\\')) return 'CSS escape';
  if (AT_RULE.test(css)) return 'CSS at-rule that loads files';
  if (LOADING_CALL.test(css)) return 'CSS function that loads files';
  for (const match of css.matchAll(URL_CALL)) {
    if (!(match[2] ?? '').trim().startsWith('#')) return 'url() outside the document';
  }
  return null;
}

/**
 * A style sheet without the statements that could load something. Each
 * top-level rule or at-rule is kept or dropped as a whole.
 */
export function cleanStyleSheet(css: string): string {
  const kept: string[] = [];
  let depth = 0;
  let start = 0;
  for (let at = 0; at < css.length; at++) {
    const char = css[at];
    if (char === '{') depth++;
    else if (char === '}') depth = Math.max(0, depth - 1);
    if ((char === '}' && depth === 0) || (char === ';' && depth === 0) || at === css.length - 1) {
      const statement = css.slice(start, at + 1);
      if (!cssProblem(statement)) kept.push(statement);
      start = at + 1;
    }
  }
  const result = kept.join('');
  return cssProblem(result) ? '' : result;
}

function isLocalLink(value: string): boolean {
  return /^#[^\s]*$/.test(value.trim());
}

/**
 * SVG presentation attributes: their values are read as CSS, so they get the
 * same check as a style sheet.
 */
const PRESENTATION = new Set([
  'alignment-baseline',
  'baseline-shift',
  'clip',
  'clip-path',
  'clip-rule',
  'color',
  'color-interpolation',
  'color-interpolation-filters',
  'cursor',
  'direction',
  'display',
  'dominant-baseline',
  'fill',
  'fill-opacity',
  'fill-rule',
  'filter',
  'flood-color',
  'flood-opacity',
  'font',
  'font-family',
  'font-size',
  'font-size-adjust',
  'font-stretch',
  'font-style',
  'font-variant',
  'font-weight',
  'image-rendering',
  'kerning',
  'letter-spacing',
  'lighting-color',
  'marker',
  'marker-end',
  'marker-mid',
  'marker-start',
  'mask',
  'opacity',
  'overflow',
  'paint-order',
  'pointer-events',
  'shape-rendering',
  'stop-color',
  'stop-opacity',
  'stroke',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-opacity',
  'stroke-width',
  'text-anchor',
  'text-decoration',
  'text-rendering',
  'transform',
  'transform-origin',
  'unicode-bidi',
  'vector-effect',
  'visibility',
  'word-spacing',
  'writing-mode',
]);

/** Whether a value has a url() that points outside the document. */
function externalUrl(value: string): boolean {
  for (const match of value.matchAll(URL_CALL)) {
    if (!(match[2] ?? '').trim().startsWith('#')) return true;
  }
  return false;
}

function attributeProblem(name: string, value: string): boolean {
  const lower = name.toLowerCase();
  if (lower === 'href' || lower.endsWith(':href')) return !isLocalLink(value);
  if (lower === 'style' || PRESENTATION.has(lower)) return cssProblem(value) !== null;
  // Other attributes (ids, classes, titles, labels) are not read as CSS, but
  // a url() pointing elsewhere is still removed.
  return externalUrl(value);
}

const CONFIG: Config = {
  USE_PROFILES: { svg: true, svgFilters: true },
  FORBID_TAGS: ['foreignObject', 'image', 'feImage'],
  // DOMPurify leaves out use because it can load other files. Here its href
  // can only point into the document.
  ADD_TAGS: ['use'],
  // Ids are kept as they are: markers and gradients are found by id, and the
  // result never goes into the page's own document.
  SANITIZE_DOM: false,
};

function onAttribute(_node: Element, data: UponSanitizeAttributeHookEvent): void {
  if (attributeProblem(data.attrName, data.attrValue)) data.keepAttr = false;
}

function onElement(node: Node): void {
  if (node.nodeName.toLowerCase() === 'style' && node.textContent !== null) {
    const clean = cleanStyleSheet(node.textContent);
    if (clean !== node.textContent) node.textContent = clean;
  }
}

function stripProlog(markup: string): string {
  return markup
    .replace(/^\uFEFF/, '')
    .replace(/<\?xml[^>]*\?>/gi, '')
    .replace(/<!DOCTYPE[^>[]*(\[[^\]]*\])?\s*>/gi, '');
}

/**
 * The cleaned SVG element of a library's output, in a document of its own.
 * Throws when there is no SVG, or when anything outside the document is still
 * referenced after cleaning.
 */
export function sanitizeSvg(markup: string): SVGSVGElement {
  DOMPurify.addHook('uponSanitizeAttribute', onAttribute);
  DOMPurify.addHook('afterSanitizeElements', onElement);
  let clean: string;
  try {
    clean = DOMPurify.sanitize(stripProlog(markup), CONFIG);
  } finally {
    DOMPurify.removeHook('uponSanitizeAttribute', onAttribute);
    DOMPurify.removeHook('afterSanitizeElements', onElement);
  }
  // Parsed again as XML, so the element is SVG whatever the page is.
  const holder = document.implementation.createHTMLDocument('');
  holder.body.innerHTML = clean;
  const parsed = holder.body.firstElementChild;
  if (!parsed || parsed.namespaceURI !== SVG_NS || parsed.localName !== 'svg') {
    throw new DiagramError('The library did not return an SVG drawing.');
  }
  const xml = new XMLSerializer().serializeToString(parsed);
  const doc = new DOMParser().parseFromString(xml, 'image/svg+xml');
  const svg = doc.documentElement;
  if (svg.namespaceURI !== SVG_NS || svg.localName !== 'svg') {
    throw new DiagramError('The library did not return an SVG drawing.');
  }
  const problem = externalReference(svg);
  if (problem) throw new DiagramError(`The drawing cannot be shown: ${problem}.`);
  return svg as unknown as SVGSVGElement;
}

/**
 * What in an SVG refers to something outside it, or could run script, or
 * null when nothing does.
 */
export function externalReference(root: Element): string | null {
  for (const element of [root, ...root.querySelectorAll('*')]) {
    const name = element.localName.toLowerCase();
    if (FORBIDDEN.has(name)) return `it contains a ${element.localName} element`;
    if (element.namespaceURI !== SVG_NS)
      return `it contains a non-SVG ${element.localName} element`;
    if (name === 'style') {
      const problem = cssProblem(element.textContent ?? '');
      if (problem) return `its style sheet has a ${problem}`;
    }
    for (const { name: attribute, value } of [...element.attributes]) {
      if (/^on/i.test(attribute)) return `it has an event attribute (${attribute})`;
      if (attributeProblem(attribute, value)) return `its ${attribute} attribute refers outside it`;
    }
  }
  return null;
}
