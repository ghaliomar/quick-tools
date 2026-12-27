import { createHash } from 'node:crypto';
import { constants, inflateRawSync, inflateSync } from 'node:zlib';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
  decodePDFRawStream,
  type PDFContext,
  type PDFObject,
  type PDFPage,
} from 'pdf-lib';

// Reading saved PDFs for the removed-pages tests: searching every byte for marker strings,
// finding the objects that belong to a page, and describing what a page draws.
//
// tests/golden/pdf-content.ts also reads content streams, for text and image positions. The
// reader here also reports the font of each string, the decoded data of each image and names
// that resolve to no resource; the two could become one module.

export const loadPdf = (bytes: Uint8Array) =>
  PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });

const N = (s: string) => PDFName.of(s);
const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');

/**
 * Undoes a PNG predictor (/Predictor 10 to 15) or an 8-bit TIFF predictor (/Predictor 2), which
 * pdf-lib does not decode. Other data comes back unchanged.
 */
function unpredict(data: Uint8Array, parms: PDFObject | undefined): Uint8Array {
  if (parms instanceof PDFArray) parms = parms.asArray().findLast((p) => p instanceof PDFDict);
  if (!(parms instanceof PDFDict)) return data;
  const num = (key: string, fallback: number) => {
    const v = parms.get(N(key));
    return v instanceof PDFNumber ? v.asNumber() : fallback;
  };
  const predictor = num('Predictor', 1);
  const colors = num('Colors', 1);
  const bits = num('BitsPerComponent', 8);
  const columns = num('Columns', 1);
  const bpp = Math.max(1, Math.ceil((colors * bits) / 8));
  const rowLength = Math.ceil((colors * bits * columns) / 8);
  if (predictor === 2 && bits === 8) {
    const out = data.slice();
    for (let row = 0; row < out.length; row += rowLength)
      for (let i = bpp; i < rowLength && row + i < out.length; i++)
        out[row + i] = ((out[row + i] ?? 0) + (out[row + i - bpp] ?? 0)) & 0xff;
    return out;
  }
  if (predictor < 10) return data;
  const rows = Math.floor(data.length / (rowLength + 1));
  const out = new Uint8Array(rows * rowLength);
  for (let r = 0; r < rows; r++) {
    const type = data[r * (rowLength + 1)];
    for (let i = 0; i < rowLength; i++) {
      const x = data[r * (rowLength + 1) + 1 + i] ?? 0;
      const a = i >= bpp ? (out[r * rowLength + i - bpp] ?? 0) : 0;
      const b = r > 0 ? (out[(r - 1) * rowLength + i] ?? 0) : 0;
      const c = i >= bpp && r > 0 ? (out[(r - 1) * rowLength + i - bpp] ?? 0) : 0;
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      const predicted = [0, a, b, (a + b) >> 1, paeth][type ?? 0] ?? 0;
      out[r * rowLength + i] = (x + predicted) & 0xff;
    }
  }
  return out;
}

function decodeStream(stream: PDFStream): Uint8Array {
  if (!(stream instanceof PDFRawStream)) return stream.getContents();
  try {
    return unpredict(decodePDFRawStream(stream).decode(), stream.dict.lookup(N('DecodeParms')));
  } catch {
    return stream.contents;
  }
}

/** The strings and names a stream's data holds when read as content, decoded. */
function streamTokens(data: Uint8Array): string {
  const out: string[] = [];
  const add = (t: Token) => {
    if ('str' in t) out.push(latin1(t.str));
    else if ('name' in t) out.push(t.name);
    else if ('arr' in t) t.arr.forEach(add);
  };
  tokens(data).forEach(add);
  return out.join('\n');
}

/**
 * The data of every `stream ... endstream` in the file, found by scanning the bytes rather than
 * by parsing, and inflated where it inflates.
 */
export function inflatedStreams(bytes: Uint8Array): Uint8Array[] {
  const text = latin1(bytes);
  const out: Uint8Array[] = [];
  const re = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (text.slice(m.index - 3, m.index) === 'end') continue;
    const start = m.index + m[0].length;
    const end = text.indexOf('endstream', start);
    if (end < 0) break;
    const data = bytes.subarray(start, end);
    for (const inflate of [inflateSync, inflateRawSync]) {
      try {
        out.push(new Uint8Array(inflate(data, { finishFlush: constants.Z_SYNC_FLUSH })));
        break;
      } catch {
        // Not compressed, or not with Flate.
      }
    }
    re.lastIndex = end;
  }
  return out;
}

/** The ways a marker can be written in a file: as is, in hex, and in UTF-16 (as is or in hex). */
function spellings(text: string): string[] {
  const utf16 = [...text].map((c) => `\0${c}`).join('');
  const hex = (s: string) => Buffer.from(s, 'latin1').toString('hex');
  return [text, hex(text), hex(text).toUpperCase(), utf16, hex(utf16), hex(utf16).toUpperCase()];
}

/** Every text string, name and decoded stream in a parsed document. */
function parsedTexts(doc: PDFDocument): { where: string; text: string }[] {
  const out: { where: string; text: string }[] = [];
  const visit = (obj: PDFObject | undefined, where: string) => {
    if (obj instanceof PDFString || obj instanceof PDFHexString)
      out.push({ where, text: obj.decodeText() });
    else if (obj instanceof PDFName) out.push({ where, text: obj.decodeText() });
    else if (obj instanceof PDFArray) obj.asArray().forEach((item) => visit(item, where));
    else if (obj instanceof PDFDict)
      obj.entries().forEach(([k, v]) => (visit(k, where), visit(v, where)));
    else if (obj instanceof PDFStream) {
      visit(obj.dict, where);
      const data = decodeStream(obj);
      out.push({ where: `${where} stream`, text: latin1(data) });
      out.push({ where: `${where} stream strings`, text: streamTokens(data) });
    }
  };
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) visit(obj, `object ${ref}`);
  const trailer = doc.context.trailerInfo;
  for (const [key, value] of Object.entries(trailer))
    visit(value as PDFObject | undefined, `trailer ${key}`);
  return out;
}

export interface MarkerHit {
  prefix: string;
  /** Where it was found: raw bytes, an inflated stream, or a parsed object. */
  where: string;
  /** The text around the hit. */
  context: string;
}

/**
 * Finds the prefixes anywhere in a PDF: in its raw bytes, in every stream inflated, and in every
 * string, name and decoded stream of the parsed document. Empty when none is there.
 */
export async function findMarkers(bytes: Uint8Array, prefixes: string[]): Promise<MarkerHit[]> {
  const hits: MarkerHit[] = [];
  const search = (text: string, where: string) => {
    for (const prefix of prefixes) {
      for (const spelling of spellings(prefix)) {
        const at = text.indexOf(spelling);
        if (at >= 0) {
          const context = text.slice(Math.max(0, at - 20), at + spelling.length + 20);
          hits.push({ prefix, where, context: context.replace(/[^\x20-\x7e]/g, '.') });
          break;
        }
      }
    }
  };
  search(latin1(bytes), 'raw bytes');
  inflatedStreams(bytes).forEach((data, i) => search(latin1(data), `inflated stream ${i + 1}`));
  for (const { where, text } of parsedTexts(await loadPdf(bytes))) search(text, where);
  return hits;
}

// ---------- objects that belong to a page ----------

const TREE_TYPES = new Set(['Page', 'Pages', 'Catalog', 'Thread', 'StructTreeRoot', 'StructElem']);
const ANNOT_SUBTYPES = new Set(
  (
    'Text Link FreeText Line Square Circle Polygon PolyLine Highlight Underline Squiggly StrikeOut ' +
    'Stamp Caret Ink Popup FileAttachment Sound Movie Widget Screen PrinterMark TrapNet Watermark ' +
    '3D Redact RichMedia Projection'
  ).split(' '),
);

const nameOf = (obj: PDFObject | undefined) =>
  obj instanceof PDFName ? obj.decodeText() : undefined;
const dictOf = (obj: PDFObject | undefined) => (obj instanceof PDFStream ? obj.dict : obj);

function typeOf(ctx: PDFContext, obj: PDFObject | undefined): string | undefined {
  const d = dictOf(obj);
  return d instanceof PDFDict ? nameOf(ctx.lookup(d.get(N('Type')))) : undefined;
}

function isAnnotation(ctx: PDFContext, obj: PDFObject | undefined): boolean {
  if (!(obj instanceof PDFDict) || obj instanceof PDFStream) return false;
  return (
    typeOf(ctx, obj) === 'Annot' ||
    ANNOT_SUBTYPES.has(nameOf(ctx.lookup(obj.get(N('Subtype')))) ?? '')
  );
}

const refsIn = (ctx: PDFContext, obj: PDFObject | undefined) => {
  const v = ctx.lookup(obj);
  return new Set(v instanceof PDFArray ? v.asArray().map(String) : []);
};

const RESOURCE_KINDS = new Set([
  'Font',
  'XObject',
  'ExtGState',
  'ColorSpace',
  'Pattern',
  'Shading',
  'Properties',
]);

/** Every name in a content stream. Names inside strings are not counted. */
function contentNames(data: Uint8Array): Set<string> {
  const names = new Set<string>();
  const add = (t: Token) => {
    if ('name' in t) names.add(t.name);
    else if ('arr' in t) t.arr.forEach(add);
  };
  tokens(data).forEach(add);
  return names;
}

/** The resource dictionary a page uses: its own or the nearest parent's, with the value as written. */
function pageResources(
  ctx: PDFContext,
  page: PDFPage,
): { value: PDFObject; dict: PDFDict } | undefined {
  let node: PDFObject | undefined = page.node;
  for (let depth = 0; node instanceof PDFDict && depth < 64; depth++) {
    const value = node.get(N('Resources'));
    const dict = ctx.lookup(value);
    if (value && dict instanceof PDFDict) return { value, dict };
    node = ctx.lookup(node.get(N('Parent')));
  }
  return undefined;
}

/**
 * The indirect objects that belong to a page (by "n g R" tag): the page itself and what it
 * refers to, without following /Parent links or entering other pages, page tree nodes, the
 * catalog, threads or the structure tree. Annotations and article beads belong to the page that
 * lists them in /Annots or /B, so links to them from elsewhere (/IRT, /Popup, /N) are not
 * followed. From a resource dictionary, only the fonts, images, forms and other resources that
 * the content names are followed, so a dictionary that several pages share does not make one
 * page's resources belong to the others. A form without resources of its own uses those of the
 * content that draws it.
 */
export function pageObjects(doc: PDFDocument, pageIndex: number): Set<string> {
  const ctx = doc.context;
  const page = doc.getPage(pageIndex);
  const ownAnnots = refsIn(ctx, page.node.get(N('Annots')));
  const ownBeads = refsIn(ctx, page.node.get(N('B')));
  const owned = new Set<string>([String(page.ref)]);
  const stack: { v: PDFObject; res: PDFDict | undefined }[] = [];
  const walkEntries = (d: PDFDict, res: PDFDict | undefined, skip: string[]) => {
    for (const [k, v] of d.entries()) if (!skip.includes(k.decodeText())) stack.push({ v, res });
  };
  const useResources = (
    names: Set<string>,
    value: PDFObject | undefined,
    res: PDFDict | undefined,
  ) => {
    if (!res) return;
    if (value instanceof PDFRef) owned.add(String(value));
    for (const [k, sub] of res.entries()) {
      const group = ctx.lookup(sub);
      if (!RESOURCE_KINDS.has(k.decodeText()) || !(group instanceof PDFDict)) {
        stack.push({ v: sub, res });
        continue;
      }
      if (sub instanceof PDFRef) owned.add(String(sub));
      for (const name of names) {
        const item = group.get(N(name));
        if (item) stack.push({ v: item, res });
      }
    }
  };

  const pageRes = pageResources(ctx, page);
  const pageData = Buffer.concat(
    streamsOf(ctx, page.node.get(N('Contents'))).flatMap((s) => [
      decodeStream(s),
      Buffer.from('\n'),
    ]),
  );
  useResources(contentNames(pageData), pageRes?.value, pageRes?.dict);
  walkEntries(page.node, pageRes?.dict, ['Parent', 'Resources']);
  for (let item = stack.pop(); item; item = stack.pop()) {
    const { v, res } = item;
    if (v instanceof PDFRef) {
      const tag = String(v);
      if (owned.has(tag)) continue;
      const obj = ctx.lookup(v);
      const type = typeOf(ctx, obj);
      if (type && TREE_TYPES.has(type)) continue;
      if (type === 'Bead' && !ownBeads.has(tag)) continue;
      if (isAnnotation(ctx, obj) && !ownAnnots.has(tag)) continue;
      owned.add(tag);
      if (obj) stack.push({ v: obj, res });
    } else if (v instanceof PDFArray) v.asArray().forEach((item) => stack.push({ v: item, res }));
    else if (v instanceof PDFStream) {
      const own = v.dict.get(N('Resources'));
      const isForm = nameOf(ctx.lookup(v.dict.get(N('Subtype')))) === 'Form';
      if (isForm || own) {
        const ownDict = ctx.lookup(own);
        useResources(
          contentNames(decodeStream(v)),
          own,
          ownDict instanceof PDFDict ? ownDict : res,
        );
        walkEntries(v.dict, res, ['Parent', 'Resources']);
      } else walkEntries(v.dict, res, ['Parent']);
    } else if (v instanceof PDFDict && nameOf(ctx.lookup(v.get(N('Subtype')))) === 'Type3') {
      // A Type 3 font draws its glyphs with its own resources, or else with those in use.
      const own = v.get(N('Resources'));
      const ownDict = ctx.lookup(own);
      const procs = ctx.lookup(v.get(N('CharProcs')));
      const names = new Set<string>();
      if (procs instanceof PDFDict)
        for (const proc of procs.values()) {
          const glyph = ctx.lookup(proc);
          if (glyph instanceof PDFStream)
            contentNames(decodeStream(glyph)).forEach((n) => names.add(n));
        }
      useResources(names, own, ownDict instanceof PDFDict ? ownDict : res);
      walkEntries(v, res, ['Parent', 'Resources']);
    } else if (v instanceof PDFDict) walkEntries(v, res, ['Parent']);
  }
  return owned;
}

/** The document's indirect objects by "n g R" tag. */
export function objectsByTag(doc: PDFDocument): Map<string, PDFObject> {
  return new Map(doc.context.enumerateIndirectObjects().map(([ref, obj]) => [String(ref), obj]));
}

/** The object with this tag, from objectsByTag. */
export function objectAt(objects: Map<string, PDFObject>, tag: string): PDFObject {
  const obj = objects.get(tag);
  if (!obj) throw new Error(`no object ${tag}`);
  return obj;
}

/** Objects that belong to one of `pages` (indices) and to none of the others. */
export function objectsOnlyOn(doc: PDFDocument, pages: number[]): Set<string> {
  const mine = new Set<string>();
  const others = new Set<string>();
  for (let i = 0; i < doc.getPageCount(); i++)
    for (const tag of pageObjects(doc, i)) (pages.includes(i) ? mine : others).add(tag);
  return new Set([...mine].filter((tag) => !others.has(tag)));
}

/**
 * What identifies an object across files: a stream's decoded data, or a dictionary's or array's
 * text with object numbers left out.
 */
export function fingerprint(obj: PDFObject): string {
  if (obj instanceof PDFStream)
    return `stream ${createHash('sha256').update(decodeStream(obj)).digest('hex')}`;
  return obj
    .toString()
    .replace(/\d+ \d+ R/g, 'R')
    .replace(/\s+/g, ' ');
}

/** Each indirect object, and each dictionary, array and stream inside it, with its fingerprint. */
export function fingerprints(doc: PDFDocument): Map<string, string> {
  const out = new Map<string, string>();
  const visit = (obj: PDFObject, where: string) => {
    if (!(obj instanceof PDFDict || obj instanceof PDFArray || obj instanceof PDFStream)) return;
    out.set(fingerprint(obj), where);
    const items =
      obj instanceof PDFArray
        ? obj.asArray()
        : (obj instanceof PDFStream ? obj.dict : obj).values();
    items.forEach((item) => visit(item, where));
  };
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) visit(obj, `object ${ref}`);
  return out;
}

/** The text of an object as written, or of a stream's decoded data. */
export function objectText(obj: PDFObject): string {
  return obj instanceof PDFStream
    ? `${obj.dict.toString()}\n${latin1(decodeStream(obj))}`
    : obj.toString();
}

// ---------- what a page draws ----------

type Token =
  | { op: string }
  | { name: string }
  | { str: Uint8Array }
  | { num: number }
  | { arr: Token[] }
  | { dict: true };

/** Tokens of a content stream: operands and operators, with arrays gathered. */
function tokens(data: Uint8Array): Token[] {
  const s = latin1(data);
  let i = 0;
  const ws = /[\0\t\n\f\r ]/;
  const delim = /[()<>[\]{}/%]/;
  const read = (): Token | 'end' | ']' | null => {
    while (i < s.length) {
      if (ws.test(s.charAt(i))) i++;
      else if (s[i] === '%') while (i < s.length && s[i] !== '\n' && s[i] !== '\r') i++;
      else break;
    }
    if (i >= s.length) return null;
    const c = s.charAt(i);
    if (c === '(') {
      const bytes: number[] = [];
      let depth = 1;
      i++;
      while (i < s.length && depth) {
        const ch = s.charAt(i++);
        if (ch === '\\') {
          const e = s.charAt(i++);
          const esc: Record<string, number> = { n: 10, r: 13, t: 9, b: 8, f: 12 };
          const known = esc[e];
          if (known !== undefined) bytes.push(known);
          else if (/[0-7]/.test(e)) {
            let oct = e;
            while (oct.length < 3 && /[0-7]/.test(s[i] ?? '')) oct += s[i++];
            bytes.push(parseInt(oct, 8) & 0xff);
          } else if (e === '\r') {
            if (s[i] === '\n') i++;
          } else if (e !== '\n') bytes.push(e.charCodeAt(0));
        } else {
          if (ch === '(') depth++;
          if (ch === ')' && --depth === 0) break;
          bytes.push(ch.charCodeAt(0));
        }
      }
      return { str: new Uint8Array(bytes) };
    }
    if (s.startsWith('<<', i) || s.startsWith('>>', i)) {
      i += 2;
      return { dict: true };
    }
    if (c === '<') {
      const end = s.indexOf('>', i);
      const hex = s.slice(i + 1, end).replace(/\s+/g, '');
      i = end + 1;
      return { str: new Uint8Array(Buffer.from(hex.length % 2 ? `${hex}0` : hex, 'hex')) };
    }
    if (c === '[') {
      i++;
      const arr: Token[] = [];
      for (let t = read(); t !== ']' && t !== null; t = read()) if (t !== 'end') arr.push(t);
      return { arr };
    }
    if (c === ']') {
      i++;
      return ']';
    }
    let j = i + 1;
    while (j < s.length && !ws.test(s.charAt(j)) && !delim.test(s.charAt(j))) j++;
    const word = s.slice(i, j);
    i = j;
    if (c === '/')
      return {
        name: word
          .slice(1)
          .replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))),
      };
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) return { num: Number(word) };
    if (word === 'ID') {
      // Inline image data runs to the EI that follows white space.
      const end = s.slice(i).search(/\sEI(?=[\s]|$)/);
      i = end < 0 ? s.length : i + end + 3;
      return 'end';
    }
    return { op: word };
  };
  const out: Token[] = [];
  for (let t = read(); t !== null; t = read()) if (t !== 'end' && t !== ']') out.push(t);
  return out;
}

export interface Drawing {
  text: string[];
  /** /BaseFont of the font in use for each text-showing operator. */
  fonts: string[];
  /** The decoded data of each image drawn. */
  images: Uint8Array[];
  /** Resources that the content names but that cannot be found. */
  missing: string[];
}

function streamsOf(ctx: PDFContext, contents: PDFObject | undefined): PDFStream[] {
  const obj = ctx.lookup(contents);
  if (obj instanceof PDFStream) return [obj];
  if (obj instanceof PDFArray) return obj.asArray().flatMap((item) => streamsOf(ctx, item));
  return [];
}

function draw(
  ctx: PDFContext,
  data: Uint8Array,
  resources: PDFDict | undefined,
  out: Drawing,
  depth: number,
) {
  const resource = (kind: string, key: string) => {
    const group = ctx.lookup(resources?.get(N(kind)));
    return group instanceof PDFDict ? ctx.lookup(group.get(N(key))) : undefined;
  };
  let font: string | undefined;
  const operands: Token[] = [];
  const show = (t: Token | undefined) => {
    if (t && 'str' in t) {
      out.text.push(latin1(t.str));
      out.fonts.push(font ?? '(no font)');
    }
  };
  for (const t of tokens(data)) {
    if (!('op' in t)) {
      operands.push(t);
      continue;
    }
    const last = operands[operands.length - 1];
    if (t.op === 'Tf') {
      const nameToken = operands[operands.length - 2];
      const key = nameToken && 'name' in nameToken ? nameToken.name : '';
      const f = resource('Font', key);
      if (f instanceof PDFDict) font = nameOf(ctx.lookup(f.get(N('BaseFont')))) ?? '(no /BaseFont)';
      else {
        font = undefined;
        out.missing.push(`font /${key}`);
      }
    } else if (t.op === 'Tj' || t.op === "'" || t.op === '"') show(last);
    else if (t.op === 'TJ' && last && 'arr' in last) {
      const text = last.arr.filter((x): x is { str: Uint8Array } => 'str' in x);
      show({ str: new Uint8Array(Buffer.concat(text.map((x) => x.str))) });
    } else if (t.op === 'Do' && last && 'name' in last) {
      const x = resource('XObject', last.name);
      const subtype =
        x instanceof PDFStream ? nameOf(ctx.lookup(x.dict.get(N('Subtype')))) : undefined;
      if (x instanceof PDFStream && subtype === 'Image') out.images.push(decodeStream(x));
      else if (x instanceof PDFStream && subtype === 'Form' && depth < 16) {
        const own = ctx.lookup(x.dict.get(N('Resources')));
        draw(ctx, decodeStream(x), own instanceof PDFDict ? own : resources, out, depth + 1);
      } else out.missing.push(`XObject /${last.name}`);
    }
    operands.length = 0;
  }
}

/** What a page's content streams draw, with the forms they draw. */
export function pageDrawing(doc: PDFDocument, pageIndex: number): Drawing {
  const ctx = doc.context;
  const page = doc.getPage(pageIndex);
  const out: Drawing = { text: [], fonts: [], images: [], missing: [] };
  const data = Buffer.concat(
    streamsOf(ctx, page.node.get(N('Contents'))).flatMap((s) => [
      decodeStream(s),
      Buffer.from('\n'),
    ]),
  );
  draw(ctx, data, pageResources(ctx, page)?.dict, out, 0);
  return out;
}

export interface Widget {
  /** The full field name: the /T of the widget and its parents, joined with dots. */
  name: string;
  /** /V of the widget or its nearest parent that has one: text, or a name for check boxes. */
  value: string | undefined;
  /** The appearance state /AS, for check boxes. */
  state: string | undefined;
  /** Text drawn by the normal appearance in use. */
  appearanceText: string[];
}

/** The form field widgets listed in a page's /Annots. */
export function pageWidgets(doc: PDFDocument, pageIndex: number): Widget[] {
  const ctx = doc.context;
  const annots = ctx.lookup(doc.getPage(pageIndex).node.get(N('Annots')));
  const out: Widget[] = [];
  for (const item of annots instanceof PDFArray ? annots.asArray() : []) {
    const w = ctx.lookup(item);
    if (!(w instanceof PDFDict) || nameOf(ctx.lookup(w.get(N('Subtype')))) !== 'Widget') continue;
    const parts: string[] = [];
    let value: string | undefined;
    let node: PDFObject | undefined = w;
    for (let depth = 0; node instanceof PDFDict && depth < 32; depth++) {
      const t = ctx.lookup(node.get(N('T')));
      if (t instanceof PDFString || t instanceof PDFHexString) parts.unshift(t.decodeText());
      const v = ctx.lookup(node.get(N('V')));
      if (value === undefined && (v instanceof PDFString || v instanceof PDFHexString))
        value = v.decodeText();
      if (value === undefined && v instanceof PDFName) value = v.decodeText();
      node = ctx.lookup(node.get(N('Parent')));
    }
    const state = nameOf(ctx.lookup(w.get(N('AS'))));
    const ap = ctx.lookup(w.get(N('AP')));
    let normal = ap instanceof PDFDict ? ctx.lookup(ap.get(N('N'))) : undefined;
    if (normal instanceof PDFDict && !(normal instanceof PDFStream) && state)
      normal = ctx.lookup(normal.get(N(state)));
    const drawn: Drawing = { text: [], fonts: [], images: [], missing: [] };
    if (normal instanceof PDFStream) {
      const res = ctx.lookup(normal.dict.get(N('Resources')));
      draw(ctx, decodeStream(normal), res instanceof PDFDict ? res : undefined, drawn, 0);
    }
    out.push({ name: parts.join('.'), value, state, appearanceText: drawn.text });
  }
  return out;
}

export interface Annotation {
  subtype: string | undefined;
  /** /NM and /Contents, where present. */
  ids: string[];
  /** For a file attachment, the embedded file's data as Latin-1 text. */
  file: string | undefined;
}

/** The annotations listed in a page's /Annots. */
export function pageAnnotations(doc: PDFDocument, pageIndex: number): Annotation[] {
  const ctx = doc.context;
  const annots = ctx.lookup(doc.getPage(pageIndex).node.get(N('Annots')));
  const out: Annotation[] = [];
  for (const item of annots instanceof PDFArray ? annots.asArray() : []) {
    const a = ctx.lookup(item);
    if (!(a instanceof PDFDict)) continue;
    const ids: string[] = [];
    for (const key of ['NM', 'Contents']) {
      const v = ctx.lookup(a.get(N(key)));
      if (v instanceof PDFString || v instanceof PDFHexString) ids.push(v.decodeText());
    }
    const fs = ctx.lookup(a.get(N('FS')));
    const ef = fs instanceof PDFDict ? ctx.lookup(fs.get(N('EF'))) : undefined;
    const data = ef instanceof PDFDict ? ctx.lookup(ef.get(N('F')) ?? ef.get(N('UF'))) : undefined;
    out.push({
      subtype: nameOf(ctx.lookup(a.get(N('Subtype')))),
      ids,
      file: data instanceof PDFStream ? latin1(decodeStream(data)) : undefined,
    });
  }
  return out;
}
