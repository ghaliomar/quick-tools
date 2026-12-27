// Sizes and files for downloads: SVG, PNG and PDF.
//
// WaveDrom and Mermaid size their SVG in px and Graphviz in pt. Files keep
// that unit. PNG is drawn at 1, 2 or 4 pixels per px and records 96, 192 or
// 384 dpi, and PDF uses 1 px = 0.75 pt.

import {
  EXPORT_INK,
  fitsCanvas,
  svgFile,
  svgPng,
  viewBoxSize,
  type Size,
} from '../../shared/export/svg-image';

export type { Size };

/** Points per CSS pixel. */
export const PT_PER_PX = 0.75;

/** Largest PDF page side, in points: the limit in the PDF specification. */
export const MAX_PDF_SIDE = 14_400;

const UNITS: Readonly<Record<string, number>> = {
  '': 1,
  px: 1,
  pt: 4 / 3,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
};

/** An SVG length in CSS px, or null for relative lengths (%, em) and other text. */
export function lengthPx(value: string | null): number | null {
  const match = /^\s*([+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(px|pt|pc|in|cm|mm)?\s*$/i.exec(
    value ?? '',
  );
  if (!match) return null;
  const number = Number(match[1]);
  const factor = UNITS[(match[2] ?? '').toLowerCase()];
  if (factor === undefined || !Number.isFinite(number) || number <= 0) return null;
  return number * factor;
}

/**
 * The size of a drawing in CSS px: its width and height attributes when both
 * are absolute lengths, otherwise its viewBox (Mermaid writes width="100%").
 */
export function diagramSize(svg: Element): Size | null {
  const width = lengthPx(svg.getAttribute('width'));
  const height = lengthPx(svg.getAttribute('height'));
  if (width !== null && height !== null) return { width, height };
  return viewBoxSize(svg);
}

/** The unit a file is written in: pt when the library sized the drawing in pt. */
export function fileUnit(svg: Element): 'pt' | 'px' {
  return /pt\s*$/i.test(svg.getAttribute('width') ?? '') ? 'pt' : 'px';
}

/** The SVG file for a drawing, in its own unit. */
export function svgDownload(svg: Element): string {
  const size = diagramSize(svg);
  if (!size) throw new Error('The drawing has no size');
  const unit = fileUnit(svg);
  const scale = unit === 'pt' ? PT_PER_PX : 1;
  return svgFile(svg, { width: size.width * scale, height: size.height * scale }, unit);
}

/** Size in whole pixels (rounded up, at least 1) of a PNG at `scale` pixels per px. */
export function pngSize(size: Size, scale: number): Size {
  const px = (value: number) => Math.max(1, Math.ceil(value * scale));
  return { width: px(size.width), height: px(size.height) };
}

/** Resolution recorded in a PNG at `scale` pixels per px. */
export function pngDpi(scale: number): number {
  return 96 * scale;
}

/** PDF page size in points. */
export function pdfSize(size: Size): Size {
  return { width: size.width * PT_PER_PX, height: size.height * PT_PER_PX };
}

/** Whether a PDF page of this size (in points) is allowed. */
export function fitsPdf(size: Size): boolean {
  return size.width <= MAX_PDF_SIDE && size.height <= MAX_PDF_SIDE;
}

const WHITE = '#ffffff';

/** A PNG of the drawing. Check the size with `fitsCanvas` first. */
export async function pngDownload(svg: Element, scale: number, white: boolean): Promise<Blob> {
  const size = diagramSize(svg);
  if (!size) throw new Error('The drawing has no size');
  const pixels = pngSize(size, scale);
  if (!fitsCanvas(pixels)) {
    throw new Error(`${pixels.width} × ${pixels.height} px is too large for a PNG`);
  }
  return svgPng(svg, pixels, { dpi: pngDpi(scale), ...(white && { background: WHITE }) });
}

const GENERIC = /\b(sans-serif|serif|monospace|cursive|fantasy)\b/i;

/** A font-family list that ends in a generic family, so svg2pdf picks a standard PDF font. */
export function withGenericFont(list: string): string {
  return GENERIC.test(list) ? list : `${list.trim()}, sans-serif`;
}

/**
 * `normal` or `bold` for a CSS font weight. The standard PDF fonts come in
 * these two weights, and svg2pdf falls back to Times for any other value
 * (WaveDrom's logic diagrams use 500, Mermaid uses bolder).
 */
export function pdfFontWeight(weight: string): 'normal' | 'bold' {
  const value = weight.trim().toLowerCase();
  if (value === 'bold' || value === 'bolder') return 'bold';
  const number = Number(value);
  return Number.isFinite(number) && number >= 600 ? 'bold' : 'normal';
}

/** A font size in pt written in px, which svg2pdf reads (it draws pt sizes at size 0). */
function sizeInPx(size: string): string {
  const match = /^\s*([\d.]+)pt\s*$/i.exec(size);
  return match ? `${Number((Number(match[1]) * (4 / 3)).toFixed(3))}px` : size;
}

/** Ids svg2pdf can look up: it fails on ids that do not start with a letter or _. */
const PLAIN_ID = /^[A-Za-z_][\w-]*$/;

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

/** Attributes of a `use` element that do not carry over to the group that replaces it. */
const USE_ONLY = new Set(['x', 'y', 'width', 'height', 'href', 'xlink:href', 'id']);

/** Most elements the copies made for `use` may add to a drawing for a PDF. */
export const MAX_INLINED = 50_000;

export const TOO_MANY_PARTS = 'Too many repeated parts for a PDF.';

/** The ids of an element and its ancestors, up to and including `top`. */
function idsUpTo(element: Element, top: Element): string[] {
  const ids: string[] = [];
  for (let node: Element | null = element; node; node = node.parentElement) {
    const id = node.getAttribute('id');
    if (id !== null) ids.push(id);
    if (node === top) break;
  }
  return ids;
}

/**
 * Replaces each `use` with a copy of what it points to, in a group moved by
 * the use's x and y. svg2pdf draws a used element as a form XObject whose
 * /BBox is the content's bounding box, and for a single horizontal line (such
 * as WaveDrom's flat high and low levels) that box has no height, so the line
 * is clipped away.
 *
 * Uses inside a copy are replaced too. A use whose target is already being
 * copied further up (a cycle, which browsers refuse to draw) or that points
 * at nothing is removed. Throws when the copies would add more than
 * `MAX_INLINED` elements.
 */
export function inlineUses(root: Element): void {
  const byId = new Map<string, Element>();
  for (const element of root.querySelectorAll('[id]')) {
    const id = element.getAttribute('id');
    if (id !== null && !byId.has(id)) byId.set(id, element);
  }
  // Copies are made from the parts as they were before any use was replaced,
  // so the result does not depend on the order of the uses.
  const originals = new Map<string, Element>();
  for (const [id, element] of byId) originals.set(id, element.cloneNode(true) as Element);
  let added = 0;

  const replace = (use: Element, chain: readonly string[]) => {
    const href = use.getAttribute('href') ?? use.getAttributeNS(XLINK_NS, 'href') ?? '';
    const id = href.startsWith('#') ? href.slice(1) : '';
    const target = byId.get(id);
    if (!target || chain.includes(id) || target.contains(use)) {
      use.remove();
      return;
    }
    const group = use.ownerDocument.createElementNS(SVG_NS, 'g');
    for (const { name, value } of [...use.attributes]) {
      if (!USE_ONLY.has(name)) group.setAttribute(name, value);
    }
    const x = Number(use.getAttribute('x') ?? 0) || 0;
    const y = Number(use.getAttribute('y') ?? 0) || 0;
    const transform = [use.getAttribute('transform'), x || y ? `translate(${x},${y})` : '']
      .filter(Boolean)
      .join(' ');
    if (transform) group.setAttribute('transform', transform);
    const clone = (originals.get(id) ?? target).cloneNode(true) as Element;
    added += 1 + clone.getElementsByTagName('*').length;
    if (added > MAX_INLINED) throw new Error(TOO_MANY_PARTS);
    // Uses inside the copy, with the ids on the way to them added to the chain.
    for (const inner of [...clone.querySelectorAll('use')]) {
      replace(inner, [...chain, ...idsUpTo(inner, clone)]);
    }
    // The copy must not repeat ids; references keep pointing at the original.
    clone.removeAttribute('id');
    for (const inner of clone.querySelectorAll('[id]')) inner.removeAttribute('id');
    if (clone.localName === 'symbol') group.append(...clone.childNodes);
    else group.append(clone);
    use.replaceWith(group);
  };

  // Uses inside defs and symbols are not drawn where they are; the copies
  // replace theirs. Markers, patterns, clip paths and masks are drawn from the
  // tree itself, so uses inside them are replaced in place.
  const drawnByReference = 'marker, pattern, clipPath, mask';
  for (const use of [...root.querySelectorAll('use')]) {
    if (!root.contains(use)) continue;
    if (use.closest('defs, symbol') && !use.closest(drawnByReference)) continue;
    replace(use, idsUpTo(use, root));
  }
}

/**
 * A copy of the drawing for svg2pdf:
 * - each `use` is replaced by a copy of its target (see `inlineUses`);
 * - font lists end in a generic family, since svg2pdf falls back to Times
 *   for names it does not know, such as Helvetica with a capital or B612;
 * - font weights are normal or bold;
 * - font sizes in pt become px (WaveDrom sizes its text in pt);
 * - ids that do not start with a letter, such as WaveDrom's #000 and #0m1
 *   bricks, are renamed along with every reference to them.
 */
export function pdfReady(svg: Element): Element {
  const copy = svg.cloneNode(true) as Element;
  inlineUses(copy);
  const elements = [copy, ...copy.querySelectorAll('*')];
  const taken = new Set(elements.map((element) => element.getAttribute('id')));
  const renamed = new Map<string, string>();
  let next = 1;
  for (const element of elements) {
    const id = element.getAttribute('id');
    if (id === null || PLAIN_ID.test(id)) continue;
    while (taken.has(`pdf-id-${next}`)) next++;
    const name = `pdf-id-${next}`;
    taken.add(name);
    renamed.set(id, name);
    element.setAttribute('id', name);
  }
  const reference = (value: string) =>
    value.replace(/url\(\s*(['"]?)#([^'")]+)\1\s*\)/g, (all, quote: string, id: string) => {
      const name = renamed.get(id);
      return name ? `url(${quote}#${name}${quote})` : all;
    });
  const fixCss = (css: string) =>
    reference(
      css
        .replace(/font-family\s*:\s*([^;}]+)/gi, (_all, list: string) => {
          return `font-family:${withGenericFont(list)}`;
        })
        .replace(/font-weight\s*:\s*([^;}!]+)/gi, (_all, weight: string) => {
          return `font-weight:${pdfFontWeight(weight)}`;
        })
        .replace(/font-size\s*:\s*([\d.]+pt)/gi, (_all, size: string) => {
          return `font-size:${sizeInPx(size)}`;
        }),
    );
  for (const element of elements) {
    for (const { name, value } of [...element.attributes]) {
      // An empty font attribute (Mermaid writes font-weight="") means nothing
      // in a browser, but would read as a value here.
      if (name.startsWith('font-') && !value.trim()) element.removeAttribute(name);
      else if (name === 'font-family') element.setAttribute(name, withGenericFont(value));
      else if (name === 'font-weight') element.setAttribute(name, pdfFontWeight(value));
      else if (name === 'font-size') element.setAttribute(name, sizeInPx(value));
      else if (name === 'style') element.setAttribute(name, fixCss(value));
      else if (name === 'href' || name.endsWith(':href')) {
        const target = renamed.get(value.trim().slice(1));
        if (value.trim().startsWith('#') && target) {
          element.setAttributeNS(
            element.getAttributeNode(name)?.namespaceURI ?? null,
            name,
            `#${target}`,
          );
        }
      } else if (value.includes('url(')) element.setAttribute(name, reference(value));
    }
    if (element.localName === 'style' && element.textContent) {
      element.textContent = fixCss(element.textContent);
    }
  }
  return copy;
}

/** Properties that `inlineComputedStyles` writes into each element's style. */
const INLINED = [
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'opacity',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'text-anchor',
  'dominant-baseline',
] as const;

/**
 * Writes the browser's computed styles into each element's style attribute
 * and removes the style sheets. svg2pdf applies only part of CSS (Mermaid's
 * class diagrams use selectors it misses, so hollow triangles came out solid
 * and class names lost their bold), while the browser has already worked out
 * every value. The drawing is put in the page out of sight for this; it has
 * been cleaned, and the page's CSP refuses anything it could load. It sits in
 * a shadow root under a wrapper with every property reset and black ink, so
 * the page's styles (dark mode's light text color, for currentColor) do not
 * reach it and its own style sheets do not reach the page.
 */
export function inlineComputedStyles(drawing: Element): void {
  const holder = document.createElement('div');
  holder.setAttribute('aria-hidden', 'true');
  holder.style.cssText = 'position:absolute;left:-100000px;top:0;overflow:hidden';
  const wrapper = document.createElement('div');
  wrapper.style.cssText = `all:initial;color:${EXPORT_INK};font:16px sans-serif`;
  wrapper.append(drawing);
  holder.attachShadow({ mode: 'open' }).append(wrapper);
  document.body.append(holder);
  try {
    const elements = [drawing, ...drawing.querySelectorAll('*')];
    const values = elements.map((element) => {
      const computed = getComputedStyle(element);
      const declarations: string[] = [];
      for (const property of INLINED) {
        let value = computed.getPropertyValue(property).trim();
        if (!value) continue;
        if (property === 'font-weight') value = pdfFontWeight(value);
        if (property === 'font-family') value = withGenericFont(value);
        declarations.push(`${property}:${value}`);
      }
      if (computed.getPropertyValue('display') === 'none') declarations.push('display:none');
      if (computed.getPropertyValue('visibility') === 'hidden')
        declarations.push('visibility:hidden');
      return declarations.join(';');
    });
    elements.forEach((element, index) => {
      if (element.localName === 'style') return;
      element.setAttribute('style', values[index] ?? '');
    });
    for (const sheet of drawing.querySelectorAll('style')) sheet.remove();
  } finally {
    holder.remove();
  }
}

/** A one-page vector PDF of the drawing, the size of the drawing. */
export async function pdfDownload(svg: Element, white: boolean): Promise<Blob> {
  const size = diagramSize(svg);
  if (!size) throw new Error('The drawing has no size');
  const page = pdfSize(size);
  if (!fitsPdf(page)) throw new Error('The drawing is too large for a PDF page');
  const [{ jsPDF }, { svg2pdf }] = await Promise.all([import('jspdf'), import('svg2pdf.js')]);
  const doc = new jsPDF({
    orientation: page.width > page.height ? 'landscape' : 'portrait',
    unit: 'pt',
    format: [page.width, page.height],
    compress: true,
  });
  if (white) {
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, page.width, page.height, 'F');
  }
  const prepared = pdfReady(svg);
  inlineComputedStyles(prepared);
  await svg2pdf(prepared, doc, {
    x: 0,
    y: 0,
    width: page.width,
    height: page.height,
    loadExternalStyleSheets: false,
    loadImages: false,
  });
  return doc.output('blob');
}
