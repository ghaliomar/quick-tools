import {
  PDFArray,
  PDFDict,
  PDFRawStream,
  PDFRef,
  decodePDFRawStream,
  type PDFDocument,
  type PDFObject,
  type PDFPage,
} from '@cantoo/pdf-lib';
import { apply, type Matrix } from '../../sign/geometry';
import { latin1, N, n4, Objects } from './objects';
import { currentAppearance, signedSigWidget } from './read';

// Flattening: widgets become page content. Each visible widget's current appearance is drawn
// where it sits (PDF 2.0, 12.5.5: its /BBox, transformed by its /Matrix, mapped onto its
// /Rect) as one Form XObject, and the widget is removed.

/** Counts q and Q in content, skipping strings, comments, names and inline image data. */
export function countQ(s: string): { open: number; unmatched: number } {
  const DELIM = ' \t\r\n\f\0()<>[]{}/%';
  let i = 0;
  let depth = 0;
  let unmatched = 0;
  const n = s.length;
  while (i < n) {
    const c = s[i] as string;
    if (c === '%') {
      while (i < n && s[i] !== '\n' && s[i] !== '\r') i++;
      continue;
    }
    if (c === '(') {
      let level = 1;
      i++;
      while (i < n && level > 0) {
        if (s[i] === '\\') i += 2;
        else {
          if (s[i] === '(') level++;
          else if (s[i] === ')') level--;
          i++;
        }
      }
      continue;
    }
    if (c === '<') {
      if (s[i + 1] === '<') {
        i += 2;
        continue;
      }
      while (i < n && s[i] !== '>') i++;
      i++;
      continue;
    }
    if (c === '/') {
      i++;
      while (i < n && !DELIM.includes(s[i] as string)) i++;
      continue;
    }
    if (DELIM.includes(c)) {
      i++;
      continue;
    }
    let j = i;
    while (j < n && !DELIM.includes(s[j] as string)) j++;
    const tok = s.slice(i, j);
    i = j;
    if (tok === 'q') depth++;
    else if (tok === 'Q') {
      if (depth) depth--;
      else unmatched++;
    } else if (tok === 'ID') {
      // Inline image: binary data up to " EI".
      const m = /\sEI(?=\s|$)/.exec(s.slice(i + 1));
      i = m ? i + 1 + m.index + 3 : n;
    }
  }
  return { open: depth, unmatched };
}

const balanced = new WeakMap<PDFDocument, Set<string>>();

/**
 * Makes sure anything drawn after a page's existing content starts from the default graphics
 * state, even when that content leaves q and Q unbalanced (it can pop more than it pushed, or
 * leave a scaled or clipped state behind). Once per page.
 */
export function balanceContent(doc: PDFDocument, page: PDFPage): void {
  let done = balanced.get(doc);
  if (!done) balanced.set(doc, (done = new Set()));
  const key = page.ref.toString();
  if (done.has(key)) return;
  done.add(key);
  const o = new Objects(doc.context);
  const raw = page.node.get(N('Contents'));
  const c = o.look(raw);
  const refs: PDFObject[] = [];
  if (c instanceof PDFArray) refs.push(...c.asArray());
  else if (raw) refs.push(raw);
  if (!refs.length) return;
  let text = '';
  let ok = true;
  for (const r of refs) {
    const s = o.look(r);
    try {
      const bytes =
        s instanceof PDFRawStream
          ? decodePDFRawStream(s).decode()
          : s && 'getContents' in s
            ? (s as { getContents(): Uint8Array }).getContents()
            : new Uint8Array(0);
      text += latin1(bytes) + '\n';
    } catch {
      ok = false;
    }
  }
  // Unreadable content: guard generously.
  const count = ok ? countQ(text) : { open: 4, unmatched: 4 };
  const pre = o.ctx.register(o.ctx.flateStream('q\n'.repeat(count.unmatched + 1), {}));
  const post = o.ctx.register(o.ctx.flateStream('\nQ'.repeat(count.open + 1), {}));
  page.node.set(N('Contents'), o.ctx.obj([pre, ...refs, post]));
}

/**
 * Widgets drawn into the page (or dropped) must not linger: tagged PDFs point at them from the
 * structure tree (/OBJR), which would keep them, their appearances (hidden fields' values
 * included) and their field data in the file. Empties them and drops those pointers.
 */
function forgetWidgets(doc: PDFDocument, o: Objects, gone: PDFDict[]) {
  if (!gone.length) return;
  const set = new Set(gone);
  for (const w of gone) for (const k of w.keys()) w.delete(k);
  const root = o.dict(doc.catalog.get(N('StructTreeRoot')));
  if (!root) return;
  const isGone = (v: PDFObject | undefined) => {
    const d = o.dict(v);
    return !!d && !d.get(N('S')) && set.has(o.dict(d.get(N('Obj'))) as PDFDict);
  };
  const seen = new Set<PDFDict>();
  const stack: (PDFDict | undefined)[] = [root];
  // Iterative and loop-safe: structure trees can be deep or broken.
  while (stack.length) {
    const node = stack.pop();
    if (!node || seen.has(node)) continue;
    seen.add(node);
    const raw = node.get(N('K'));
    const k = o.look(raw);
    if (k instanceof PDFArray) {
      for (let i = k.size() - 1; i >= 0; i--) {
        if (isGone(k.get(i))) k.remove(i);
        else stack.push(o.dict(k.get(i)));
      }
    } else if (isGone(raw)) node.delete(N('K'));
    else if (k instanceof PDFDict) stack.push(k);
  }
}

/**
 * Turns widgets into page content. Hidden and NoView widgets are removed without being drawn.
 * `which` is a set of widget dictionaries, or null for all. With `which`, the flattened widgets
 * leave the field tree, and fields left with no widgets leave the form. Widgets of signed
 * signature fields stay. Returns how many widgets were flattened.
 */
export function flattenWidgets(doc: PDFDocument, which: Set<PDFDict> | null): number {
  const o = new Objects(doc.context);
  const gone: PDFDict[] = [];
  doc.getPages().forEach((page, pi) => {
    let annots: PDFArray | undefined;
    try {
      annots = o.array(page.node.get(N('Annots')));
    } catch {
      annots = undefined;
    }
    if (!annots) return;
    const keep: PDFObject[] = [];
    const ops: string[] = [];
    const xobjects = new Map<string, PDFObject>();
    let k = 0;
    for (const raw of annots.asArray()) {
      const w = o.dict(raw);
      if (
        !w ||
        o.look(w.get(N('Subtype'))) !== N('Widget') ||
        (which && !which.has(w)) ||
        signedSigWidget(o, w)
      ) {
        keep.push(raw);
        continue;
      }
      gone.push(w);
      const flags = o.num(w.get(N('F')), 0);
      if (flags & (2 | 32)) continue;
      const ap = currentAppearance(o, w);
      if (!ap) continue;
      const b = o.numbers(ap.stream.dict.get(N('BBox')));
      let r = o.numbers(w.get(N('Rect')));
      if (b.length < 4 || r.length < 4 || ![...b, ...r].every(Number.isFinite)) continue;
      r = [
        Math.min(r[0] ?? 0, r[2] ?? 0),
        Math.min(r[1] ?? 0, r[3] ?? 0),
        Math.max(r[0] ?? 0, r[2] ?? 0),
        Math.max(r[1] ?? 0, r[3] ?? 0),
      ];
      const mm = o.array(ap.stream.dict.get(N('Matrix')));
      const m = (
        mm
          ? [0, 1, 2, 3, 4, 5].map((j) => o.num(mm.get(j), j === 0 || j === 3 ? 1 : 0))
          : [1, 0, 0, 1, 0, 0]
      ) as Matrix;
      const [b0 = 0, b1 = 0, b2 = 0, b3 = 0] = b;
      const pts = [
        [b0, b1],
        [b2, b1],
        [b0, b3],
        [b2, b3],
      ].map(([x = 0, y = 0]) => apply(m, x, y));
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const tx0 = Math.min(...xs);
      const tx1 = Math.max(...xs);
      const ty0 = Math.min(...ys);
      const ty1 = Math.max(...ys);
      if (tx1 - tx0 <= 0 || ty1 - ty0 <= 0) continue;
      const [r0 = 0, r1 = 0, r2 = 0, r3 = 0] = r;
      const sx = (r2 - r0) / (tx1 - tx0);
      const sy = (r3 - r1) / (ty1 - ty0);
      const name = `QTFlat${pi}_${k++}`;
      xobjects.set(name, ap.ref instanceof PDFRef ? ap.ref : o.ctx.register(ap.stream));
      ops.push(
        `q ${[sx, 0, 0, sy, r0 - tx0 * sx, r1 - ty0 * sy].map(n4).join(' ')} cm /${name} Do Q`,
      );
    }
    if (keep.length === annots.size()) return;
    page.node.set(N('Annots'), o.ctx.obj(keep));
    if (!ops.length) return;
    let res = page.node.Resources();
    if (!res) {
      res = o.ctx.obj({});
      page.node.set(N('Resources'), res);
    }
    let xo = o.dict(res.get(N('XObject')));
    if (!xo) {
      xo = o.ctx.obj({});
      res.set(N('XObject'), xo);
    }
    for (const [name, ref] of xobjects) xo.set(N(name), ref);
    balanceContent(doc, page);
    page.node.addContentStream(o.ctx.register(o.ctx.flateStream(ops.join('\n'), {})));
  });
  if (which) {
    // Take the flattened widgets out of the field tree; drop fields left without widgets.
    const acro = o.dict(doc.catalog.get(N('AcroForm')));
    for (const w of gone) {
      let child: PDFDict = w;
      for (let guard = 0; guard < 32; guard++) {
        const parent = o.dict(child.get(N('Parent')));
        const list = parent
          ? o.array(parent.get(N('Kids')))
          : acro
            ? o.array(acro.get(N('Fields')))
            : undefined;
        if (list)
          for (let i = list.size() - 1; i >= 0; i--)
            if (o.dict(list.get(i)) === child) list.remove(i);
        if (!parent) break;
        const kids = o.array(parent.get(N('Kids')));
        if (kids && kids.size() > 0) break;
        child = parent;
      }
    }
  }
  forgetWidgets(doc, o, gone);
  return gone.length;
}

/** Reduces the field tree to the given fields and the parents leading to them. */
export function keepOnlyFields(o: Objects, acro: PDFDict, termList: PDFDict[]): void {
  const keep = new Set<PDFDict>();
  const terms = new Set<PDFDict>(termList);
  for (const t of termList) {
    let d: PDFDict | undefined = t;
    for (let k = 0; d && k < 32; k++) {
      keep.add(d);
      d = o.dict(d.get(N('Parent')));
    }
  }
  // A field tree that loops back on itself is cut where it loops.
  const visited = new Set<PDFDict>();
  const prune = (arr: PDFArray, parent: PDFDict | null): PDFObject[] => {
    const out: PDFObject[] = [];
    for (const raw of arr.asArray()) {
      const d = o.dict(raw);
      if (d && visited.has(d)) continue;
      if (d) visited.add(d);
      // Kids of a kept field that are not fields themselves are its widgets: kept.
      if ((d && keep.has(d)) || (parent && terms.has(parent) && d && !d.get(N('T')))) {
        out.push(raw);
        const kids = d ? o.array(d.get(N('Kids'))) : undefined;
        if (kids && d && !terms.has(d)) d.set(N('Kids'), o.ctx.obj(prune(kids, d)));
      }
    }
    return out;
  };
  const top = o.array(acro.get(N('Fields')));
  acro.set(N('Fields'), o.ctx.obj(top ? prune(top, null) : []));
}
