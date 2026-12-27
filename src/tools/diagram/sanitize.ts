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
const XLINK_NS = 'http://www.w3.org/1999/xlink';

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
  const repetition = repetitionProblem(svg);
  if (repetition === 'depth') throw new DiagramError(TOO_REPETITIVE);
  if (repetition === 'size') throw new DiagramError(TOO_MANY_ELEMENTS);
  return svg as unknown as SVGSVGElement;
}

export const TOO_REPETITIVE = 'The drawing repeats itself too deeply to show.';

export const TOO_MANY_ELEMENTS = 'The drawing is too large to show.';

/** Deepest chain of `use` elements that point at parts holding more of them. */
export const MAX_USE_DEPTH = 32;

/**
 * Most elements a drawing may draw: its own, plus a copy of its target for
 * every `use`. Chromium takes about 5 µs per drawn element, so this is about
 * 5 s at worst; large WaveDrom diagrams draw a few hundred thousand.
 */
export const MAX_DRAWN_ELEMENTS = 1_000_000;

interface Repetition {
  /** Longest chain of uses, starting with a use in this part. */
  depth: number;
  /** Elements drawn for one copy of this part, uses counted as copies. */
  size: number;
}

/**
 * Whether the `use` elements of a drawing nest deeper than `MAX_USE_DEPTH`
 * ('depth'), or make it draw more than `MAX_DRAWN_ELEMENTS` ('size'), or
 * null when neither. Browsers draw a deep chain of uses in time that grows
 * with the square of its length (3,000 levels freeze the page), and a few
 * uses of parts full of uses multiply. Each part is measured once. A use that
 * points back at a part it is inside, which browsers do not draw and the PDF
 * step drops, counts for nothing; so does a use that points at nothing.
 */
export function repetitionProblem(root: Element): 'depth' | 'size' | null {
  const byId = new Map<string, Element>();
  for (const element of root.querySelectorAll('[id]')) {
    const id = element.getAttribute('id');
    if (id !== null && !byId.has(id)) byId.set(id, element);
  }
  const targetOf = (use: Element) => {
    const href = use.getAttribute('href') ?? use.getAttributeNS(XLINK_NS, 'href') ?? '';
    return href.startsWith('#') ? href.slice(1) : '';
  };
  const done = new Map<string, Repetition>();
  const visiting = new Set<string>();
  const cap = MAX_DRAWN_ELEMENTS + 1;

  // Depth-first over parts without recursion, so a long chain cannot
  // overflow the stack. A part is finished once every part it uses is.
  const measure = (element: Element): Repetition => {
    let depth = 0;
    let size = 1 + element.getElementsByTagName('*').length;
    for (const use of element.getElementsByTagName('use')) {
      const part = done.get(targetOf(use));
      if (!part) continue;
      depth = Math.max(depth, 1 + part.depth);
      size = Math.min(cap, size + part.size);
    }
    return { depth, size };
  };
  for (const start of byId.keys()) {
    if (done.has(start)) continue;
    const stack: { id: string; entered: boolean }[] = [{ id: start, entered: false }];
    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      if (!top) break;
      const element = byId.get(top.id);
      if (!element || done.has(top.id)) {
        stack.pop();
        continue;
      }
      if (top.entered) {
        stack.pop();
        visiting.delete(top.id);
        done.set(top.id, measure(element));
        continue;
      }
      top.entered = true;
      visiting.add(top.id);
      for (const use of element.getElementsByTagName('use')) {
        const id = targetOf(use);
        // A use of a part still being measured closes a cycle and is dropped.
        if (byId.has(id) && !done.has(id) && !visiting.has(id)) {
          stack.push({ id, entered: false });
        }
      }
    }
  }
  const whole = measure(root);
  if (whole.depth > MAX_USE_DEPTH) return 'depth';
  return whole.size > MAX_DRAWN_ELEMENTS ? 'size' : null;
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
