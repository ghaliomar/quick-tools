import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
  decodePDFRawStream,
  type PDFContext,
  type PDFDocument,
  type PDFObject,
} from '@cantoo/pdf-lib';

// Before pages are copied, make sure nothing from removed pages can come along hidden.
// copyPages copies everything reachable from a page, and many things lead from one page to
// another: links, form buttons and page actions, an annotation's /P, replies (/IRT), popups,
// form-field trees (/Parent, /Kids), article beads, inherited attributes, and resource
// dictionaries shared by every page (which list every page's images and forms). So:
//  - each page's resources, and those of every form, tiling pattern and Type 3 font, are cut
//    down to the names its content uses, together with the names used by what draws with
//    those resources without having its own: forms, soft mask groups, tiling patterns and
//    Type 3 glyphs;
//  - everything a page can reach is walked, and references to any page, page tree node or
//    the catalog, and to annotations other than through a page's own /Annots, are cut, as are
//    /Parent, /IRT and /Fields links between annotations and form fields;
//  - internal links and GoTo actions, which can only lead nowhere after that (named
//    destinations are not copied either), are removed. Web links stay.
// Kept pages look the same. Form fields lose their field structure; copyPages never carries
// the form over. This runs once per document and changes the loaded document in place; the
// walk is shared by all pages, so it takes time linear in the size of the file.

// prettier-ignore
const ANNOT_SUBTYPES = [
  'Text', 'Link', 'FreeText', 'Line', 'Square', 'Circle', 'Polygon', 'PolyLine', 'Highlight',
  'Underline', 'Squiggly', 'StrikeOut', 'Stamp', 'Caret', 'Ink', 'Popup', 'FileAttachment',
  'Sound', 'Movie', 'Widget', 'Screen', 'PrinterMark', 'TrapNet', 'Watermark', '3D', 'Redact',
  'RichMedia', 'Projection',
];
const RESOURCE_KINDS = new Set([
  'Font',
  'XObject',
  'ExtGState',
  'ColorSpace',
  'Pattern',
  'Shading',
  'Properties',
]);

const N = (name: string) => PDFName.of(name);
const TYPE = N('Type');
const SUBTYPE = N('Subtype');
const RESOURCES = N('Resources');
const CONTENTS = N('Contents');
const ANNOTS = N('Annots');
const KIDS = N('Kids');
const PARENT = N('Parent');
const XOBJECT = N('XObject');
const FONT = N('Font');
const EXTGSTATE = N('ExtGState');
const PATTERN = N('Pattern');

/** Documents already cleaned. */
const stripped = new WeakSet<PDFDocument>();

/** The bytes of a stream as text (one character per byte), or null when it cannot be decoded. */
function streamText(stream: PDFObject | undefined): string | null {
  if (!(stream instanceof PDFRawStream)) return null;
  let bytes: Uint8Array;
  try {
    bytes = decodePDFRawStream(stream).decode();
  } catch {
    return null;
  }
  let text = '';
  for (let k = 0; k < bytes.length; k += 0x8000)
    text += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
  return text;
}

/**
 * Every name (without its slash) written in content streams, or null when one cannot be
 * decoded. Over-inclusive on purpose (names inside strings count too): it only decides which
 * resources a stream might use.
 */
function contentNames(ctx: PDFContext, contents: PDFObject | undefined): Set<string> | null {
  const parts: (PDFObject | undefined)[] = [];
  if (contents instanceof PDFArray)
    for (let i = 0; i < contents.size(); i++) parts.push(contents.get(i));
  else parts.push(contents);
  const names = new Set<string>();
  for (const part of parts) {
    const text = streamText(part instanceof PDFRef ? ctx.lookup(part) : part);
    if (text === null) return null;
    for (const m of text.matchAll(/\/([^\s/[\]()<>{}%]*)/g))
      names.add(
        (m[1] ?? '').replace(/#([0-9a-fA-F]{2})/g, (_, h: string) =>
          String.fromCharCode(parseInt(h, 16)),
        ),
      );
  }
  return names;
}

export function stripPageReferences(doc: PDFDocument): void {
  if (stripped.has(doc)) return;
  stripped.add(doc);
  const ctx = doc.context;
  const DROP = new Set([PARENT, N('IRT'), N('Fields'), N('PieceInfo')]); // PieceInfo: private app data
  const annotNames = new Set(ANNOT_SUBTYPES.map(N));
  const PAGE = N('Page');
  const PAGES = N('Pages');
  const CATALOG = N('Catalog');
  const FORM = N('Form');

  const lookup = (v: PDFObject | undefined): PDFObject | undefined =>
    v instanceof PDFRef ? ctx.lookup(v) : v;
  const dictOf = (v: PDFObject | undefined) => (v instanceof PDFStream ? v.dict : v);
  const typeOf = (d: PDFDict) => lookup(d.get(TYPE));
  const subtypeOf = (d: PDFDict) => lookup(d.get(SUBTYPE));

  // Pages and page tree nodes, found by walking the tree itself: a page without /Type, which
  // pdf-lib skips, is still a page.
  const pageTags = new Set<string>();
  const treeTags = new Set<string>();
  const root = ctx.trailerInfo.Root;
  if (root) treeTags.add(root.toString());
  const walkTree = (ref: PDFObject | undefined, depth: number) => {
    if (!(ref instanceof PDFRef) || depth > 64) return;
    const tag = ref.toString();
    if (pageTags.has(tag) || treeTags.has(tag)) return;
    const d = dictOf(ctx.lookup(ref));
    if (!(d instanceof PDFDict)) return;
    const kids = lookup(d.get(KIDS));
    if (kids instanceof PDFArray) {
      treeTags.add(tag);
      for (let i = 0; i < kids.size(); i++) walkTree(kids.get(i), depth + 1);
    } else pageTags.add(tag);
  };
  walkTree(doc.catalog.get(PAGES), 0);
  const pages = doc.getPages();
  for (const p of pages) pageTags.add(p.ref.toString());

  const isTreeNode = (v: PDFObject | undefined) => {
    const d = dictOf(v);
    if (!(d instanceof PDFDict)) return false;
    const t = typeOf(d);
    return t === PAGE || t === PAGES || t === CATALOG;
  };
  const isAnnot = (v: PDFObject | undefined) => {
    if (!(v instanceof PDFDict)) return false;
    const st = subtypeOf(v);
    return typeOf(v) === N('Annot') || (st instanceof PDFName && annotNames.has(st));
  };
  const forbidden = (v: PDFObject | undefined) => {
    if (v instanceof PDFRef) {
      const tag = v.toString();
      if (pageTags.has(tag) || treeTags.has(tag)) return true;
      v = ctx.lookup(v);
    }
    return isTreeNode(v) || isAnnot(v);
  };
  // A GoTo action leads to a page of this file, through a page reference (cut) or a named
  // destination (not copied), so it can only lead nowhere once copied.
  const isGoTo = (v: PDFObject | undefined) => {
    const d = lookup(v);
    return d instanceof PDFDict && lookup(d.get(N('S'))) === N('GoTo');
  };
  const internalLink = (annot: PDFDict) =>
    subtypeOf(annot) === N('Link') && (!!annot.get(N('Dest')) || isGoTo(annot.get(N('A'))));

  /**
   * Names used by what draws with the resources named `name` in `res` without resources of
   * its own: a form XObject, a Type 3 font's glyphs, a soft mask group in a graphics state, or
   * a tiling pattern. Their content uses `res` too. Null when such content cannot be read.
   */
  const borrowedNames = (res: PDFDict, name: string): Set<string> | null => {
    const out = new Set<string>();
    const key = N(name);
    const add = (names: Set<string> | null) => {
      if (!names) return false;
      for (const n of names) out.add(n);
      return true;
    };
    const entry = (kind: PDFName) => {
      const sub = lookup(res.get(kind));
      return sub instanceof PDFDict ? lookup(sub.get(key)) : undefined;
    };
    const xo = entry(XOBJECT);
    if (xo instanceof PDFStream && lookup(xo.dict.get(SUBTYPE)) === FORM && !xo.dict.get(RESOURCES))
      if (!add(contentNames(ctx, xo))) return null;
    const font = entry(FONT);
    if (font instanceof PDFDict && subtypeOf(font) === N('Type3') && !font.get(RESOURCES))
      if (!add(glyphNames(font))) return null;
    const gs = entry(EXTGSTATE);
    const smask = gs instanceof PDFDict ? lookup(gs.get(N('SMask'))) : undefined;
    const group = smask instanceof PDFDict ? lookup(smask.get(N('G'))) : undefined;
    if (group instanceof PDFStream && !group.dict.get(RESOURCES))
      if (!add(contentNames(ctx, group))) return null;
    const pattern = entry(PATTERN);
    if (pattern instanceof PDFStream && !pattern.dict.get(RESOURCES))
      if (!add(contentNames(ctx, pattern))) return null;
    return out;
  };

  /** Names used by the glyph procedures of a Type 3 font, or null if one cannot be read. */
  const glyphNames = (font: PDFDict): Set<string> | null => {
    const procs = lookup(font.get(N('CharProcs')));
    const names = new Set<string>();
    if (!(procs instanceof PDFDict)) return names;
    for (const [, proc] of procs.entries()) {
      const more = contentNames(ctx, proc);
      if (!more) return null;
      for (const n of more) names.add(n);
    }
    return names;
  };

  /**
   * A copy of a resource dictionary keeping only the entries `names` mentions, and those
   * used by content that borrows these resources (see borrowedNames), and so on. Null (keep
   * everything) when such content cannot be read. Loops over the few names the streams use,
   * not over the dictionary, which may list every page's resources.
   */
  const pruned = (res: PDFDict, names: Set<string>): PDFDict | null => {
    const all = new Set(names);
    const todo = [...names];
    while (todo.length) {
      const more = borrowedNames(res, todo.pop() as string);
      if (!more) return null;
      for (const n of more)
        if (!all.has(n)) {
          all.add(n);
          todo.push(n);
        }
    }
    const keys = [...all].map(N);
    const out = ctx.obj({});
    for (const [key, value] of res.entries()) {
      const sub = lookup(value);
      if (!RESOURCE_KINDS.has(key.decodeText()) || !(sub instanceof PDFDict)) {
        out.set(key, value);
        continue;
      }
      const keep = ctx.obj({});
      for (const k of keys) {
        const v = sub.get(k);
        if (v !== undefined) keep.set(k, v);
      }
      out.set(key, keep);
    }
    return out;
  };

  /** Cuts the resources of something with its own content and resources down to what it uses. */
  const pruneOwn = (holder: PDFDict, names: Set<string> | null) => {
    const res = lookup(holder.get(RESOURCES));
    if (!(res instanceof PDFDict) || !names) return;
    const p = pruned(res, names);
    if (p) holder.set(RESOURCES, p);
  };

  // A form widget is about to lose its /Parent (the field tree leads to other pages' fields).
  // It gets its own field's name, type and value first, so it stays a valid field on its own.
  const T = N('T');
  const textOf = (v: PDFObject | undefined) =>
    v instanceof PDFString || v instanceof PDFHexString || v instanceof PDFName
      ? v.decodeText()
      : null;
  const adoptField = (w: PDFDict) => {
    const parts: string[] = [];
    const own = textOf(lookup(w.get(T)));
    if (own !== null) parts.push(own);
    let node = lookup(w.get(PARENT));
    for (let depth = 0; node instanceof PDFDict && depth < 32; depth++) {
      const t = textOf(lookup(node.get(T)));
      if (t !== null) parts.unshift(t);
      for (const k of ['FT', 'Ff', 'V', 'DV', 'DA', 'Q']) {
        const key = N(k);
        const value = node.get(key);
        if (!w.has(key) && value !== undefined) w.set(key, value);
      }
      node = lookup(node.get(PARENT));
    }
    if (parts.length) w.set(T, PDFHexString.fromText(parts.join('.')));
  };

  const WIDGET = N('Widget');
  const seen = new Set<string>();
  const stack: PDFObject[] = [];
  const scrub = (container: PDFObject) => {
    if (container instanceof PDFRawStream) pruneOwn(container.dict, contentNames(ctx, container));
    const d = dictOf(container);
    if (d instanceof PDFDict) {
      if (subtypeOf(d) === N('Type3')) pruneOwn(d, glyphNames(d));
      if (d.get(PARENT) && subtypeOf(d) === WIDGET) adoptField(d);
      for (const [key, value] of d.entries()) {
        if (DROP.has(key) || forbidden(value) || isGoTo(value)) d.delete(key);
        else stack.push(value);
      }
    } else if (d instanceof PDFArray) {
      for (let k = 0; k < d.size(); k++) {
        const x = d.get(k);
        if (forbidden(x) || isGoTo(x)) d.set(k, PDFNull);
        else stack.push(x);
      }
    }
  };
  // Iterative, so long chains (beads, /Next actions) cannot overflow the stack.
  const drain = () => {
    while (stack.length) {
      let v: PDFObject | undefined = stack.pop();
      if (v instanceof PDFRef) {
        const tag = v.toString();
        if (seen.has(tag)) continue;
        seen.add(tag);
        v = ctx.lookup(v);
      }
      if (v instanceof PDFDict || v instanceof PDFArray || v instanceof PDFStream) scrub(v);
    }
  };

  const fallback: Record<string, () => PDFObject> = {
    MediaBox: () => ctx.obj([0, 0, 612, 792]),
    Rotate: () => ctx.obj(0),
    Resources: () => ctx.obj({}),
  };
  for (const page of pages) {
    const node = page.node;
    seen.add(page.ref.toString());
    // copyPages also copies inherited attributes; they become the page's own so they are cleaned.
    for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) {
      const key = N(k);
      if (!node.has(key)) {
        const v = node.getInheritableAttribute(key);
        if (v !== undefined) node.set(key, v);
      }
    }
    node.delete(N('B')); // article beads chain through other pages
    node.delete(N('PieceInfo')); // application data (Illustrator keeps whole artboards there)

    // Resources: only what this page's content uses (shared dictionaries list every page's).
    const contents = node.get(CONTENTS);
    pruneOwn(node, contents ? contentNames(ctx, contents) : new Set());

    // The page's own annotations, without internal links: the only way to reach annotations.
    const annots = lookup(node.get(ANNOTS));
    const keep: PDFObject[] = [];
    if (annots instanceof PDFArray) {
      for (let i = 0; i < annots.size(); i++) {
        const a = annots.get(i);
        const ad = lookup(a);
        if (ad instanceof PDFDict && internalLink(ad)) continue;
        if (a instanceof PDFRef && (pageTags.has(a.toString()) || treeTags.has(a.toString())))
          continue;
        keep.push(a);
      }
    }
    if (node.get(ANNOTS)) node.set(ANNOTS, ctx.obj(keep));

    for (const [key, value] of node.entries()) {
      const k = key.decodeText();
      if (k === 'Parent' || k === 'Annots') continue; // copyPages handles /Parent; annots below
      if (forbidden(value) || isGoTo(value)) {
        const make = fallback[k];
        if (k === 'CropBox') node.set(key, node.get(N('MediaBox')) ?? ctx.obj([0, 0, 612, 792]));
        else if (make) node.set(key, make());
        else node.delete(key);
      } else stack.push(value);
    }
    for (const a of keep) {
      if (a instanceof PDFRef) {
        if (seen.has(a.toString())) continue;
        seen.add(a.toString());
      }
      const ad = lookup(a);
      if (ad instanceof PDFDict) scrub(ad);
    }
    drain();
  }
}
