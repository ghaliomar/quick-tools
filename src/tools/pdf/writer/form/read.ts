import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFStream,
  type PDFDocument,
  type PDFObject,
  type PDFPage,
} from '@cantoo/pdf-lib';
import {
  normalizeBox,
  normalizeRotation,
  visibleBox,
  type Box,
  type PageGeometry,
} from '../../sign/geometry';
import { optionLabel, parseDA, readableName, type DefaultAppearance } from '../../sign/text';
import type { FieldInfo, WidgetInfo, XfaKind } from '../../sign/types';
import { N, Objects } from './objects';

// Reading a PDF's form into a plain model, found through the widgets on the pages: widgets
// missing from /Fields count, and fields with no widget on any page do not. Fields that share
// a fully qualified name are one field, as the PDF specification says.

/** Field flags (/Ff). */
export const FF = {
  readOnly: 1,
  required: 2,
  multiline: 4096,
  password: 8192,
  radio: 32768,
  push: 65536,
  combo: 131072,
  edit: 262144,
  multiSelect: 2097152,
  comb: 16777216,
  unison: 33554432,
} as const;

/** A field with the PDF objects behind it. */
export interface Field extends FieldInfo {
  da: DefaultAppearance;
  /** The field dictionaries that carry this name (usually one). */
  terms: PDFDict[];
  /** The widget dictionaries, in the order of `widgets`. */
  widgetDicts: PDFDict[];
}

export interface Form {
  fields: Field[];
  acro: PDFDict | null;
  /** Some field holds a digital signature. */
  signed: boolean;
  /**
   * The form's /SigFlags has SignaturesExist and AppendOnly, as signing tools set them.
   * SignaturesExist alone only means there is a signature field.
   */
  signaturesExist: boolean;
  /** Widgets left out, in words for the page. */
  notes: string[];
}

/** 'none', 'hybrid' (XFA and a normal AcroForm) or 'dynamic' (XFA only). */
export function xfaKind(doc: PDFDocument): XfaKind {
  const o = new Objects(doc.context);
  const acro = o.dict(doc.catalog.get(N('AcroForm')));
  if (!acro || !acro.get(N('XFA'))) return 'none';
  const fields = o.array(acro.get(N('Fields')));
  const needsRendering = o.look(doc.catalog.get(N('NeedsRendering')));
  if (needsRendering?.toString() === 'true' || !fields?.size()) return 'dynamic';
  return 'hybrid';
}

/** How a page is shown, as pdf.js shows it. */
export function pageGeometry(page: PDFPage): PageGeometry {
  const box = (key: string) => {
    let v: PDFObject | undefined;
    try {
      v = page.node.getInheritableAttribute(N(key));
    } catch {
      return null;
    }
    const arr = v instanceof PDFRef ? page.doc.context.lookup(v) : v;
    if (!(arr instanceof PDFArray) || arr.size() < 4) return null;
    const nums = arr.asArray().map((x) => {
      const n = x instanceof PDFRef ? page.doc.context.lookup(x) : x;
      return n instanceof PDFNumber ? n.asNumber() : NaN;
    });
    return nums.slice(0, 4).every(Number.isFinite) ? nums.slice(0, 4) : null;
  };
  let rotate: PDFObject | undefined;
  try {
    rotate = page.node.Rotate();
  } catch {
    rotate = undefined;
  }
  return {
    view: visibleBox(box('MediaBox'), box('CropBox')),
    rotate: normalizeRotation(rotate instanceof PDFNumber ? rotate.asNumber() : 0),
  };
}

/**
 * The normal appearance a widget shows now: the stream itself, or for check boxes and radio
 * buttons the one /AS names.
 */
export function currentAppearance(
  o: Objects,
  w: PDFDict,
): { stream: PDFStream; ref: PDFObject } | null {
  const ap = o.dict(w.get(N('AP')));
  if (!ap) return null;
  const raw = ap.get(N('N'));
  const n = o.look(raw);
  if (n instanceof PDFStream && raw) return { stream: n, ref: raw };
  if (!(n instanceof PDFDict)) return null;
  const as = o.look(w.get(N('AS')));
  if (!(as instanceof PDFName)) return null;
  const sRaw = n.get(as);
  const s = o.look(sRaw);
  return s instanceof PDFStream && sRaw ? { stream: s, ref: sRaw } : null;
}

/**
 * A widget of a signature field that holds a signature (/FT /Sig with a /V dictionary). These
 * are never flattened or removed: the signature lives in the field, not in its picture.
 */
export function signedSigWidget(o: Objects, w: PDFDict): boolean {
  const term = w.get(N('T')) ? w : (o.dict(w.get(N('Parent'))) ?? w);
  return o.inherit(term, 'FT') === N('Sig') && o.inherit(term, 'V') instanceof PDFDict;
}

/** The state a check box or radio button widget turns on. */
function onState(o: Objects, w: PDFDict): string {
  const n = o.dict(o.dict(w.get(N('AP')))?.get(N('N')));
  if (n) {
    const keys = n
      .keys()
      .map((k) => k.decodeText())
      .filter((k) => k !== 'Off');
    if (keys[0] !== undefined) return keys[0];
  }
  const as = o.str(w.get(N('AS')));
  return as && as !== 'Off' ? as : 'Yes';
}

const qualifiedName = (o: Objects, d: PDFDict | undefined) => {
  const parts: string[] = [];
  for (let k = 0; d && k < 32; k++) {
    const t = o.str(d.get(N('T')));
    if (t !== null) parts.unshift(t);
    d = o.dict(d.get(N('Parent')));
  }
  return parts.join('.');
};

export function readForm(doc: PDFDocument): Form {
  const o = new Objects(doc.context);
  const acro = o.dict(doc.catalog.get(N('AcroForm'))) ?? null;
  const acroDA = acro ? o.str(acro.get(N('DA'))) : null;
  const acroQ = acro ? o.num(acro.get(N('Q')), 0) : 0;
  const byName = new Map<string, Field>();
  const out: Field[] = [];
  const notes: string[] = [];
  const note = (text: string) => {
    if (!notes.includes(text)) notes.push(text);
  };

  const newField = (term: PDFDict, name: string): Field => {
    const ff = o.num(o.inherit(term, 'Ff'), 0);
    const ftObj = o.inherit(term, 'FT');
    const ft = ftObj instanceof PDFName ? ftObj.decodeText() : null;
    const tu = o.str(term.get(N('TU')));
    const da = parseDA(o.str(o.inherit(term, 'DA')) ?? acroDA);
    const f: Field = {
      name,
      label: tu?.trim() ? tu.trim() : readableName(name),
      type: 'unknown',
      value: null,
      options: null,
      readOnly: !!(ff & FF.readOnly),
      required: !!(ff & FF.required),
      multiline: false,
      password: false,
      comb: false,
      maxLength: null,
      editable: false,
      multiSelect: false,
      unison: false,
      signed: false,
      fontSize: da.size,
      align: o.num(o.inherit(term, 'Q'), acroQ),
      widgets: [],
      da,
      terms: [],
      widgetDicts: [],
    };
    const v = o.inherit(term, 'V');
    if (ft === 'Tx') {
      f.type = 'text';
      // A password field is always one masked line, even when it is also marked multi-line.
      f.password = !!(ff & FF.password);
      f.multiline = !!(ff & FF.multiline) && !f.password;
      const ml = o.num(o.inherit(term, 'MaxLen'), null);
      // /MaxLen 0 means no limit, as pdf.js reads it.
      f.maxLength = ml !== null && ml > 0 ? Math.floor(ml) : null;
      f.comb = !!(ff & FF.comb) && (f.maxLength ?? 0) > 0 && !f.multiline && !f.password;
      // PDF line breaks are often \r.
      f.value = (o.str(v) ?? '').replace(/\r\n?/g, '\n');
    } else if (ft === 'Btn') {
      f.type = ff & FF.push ? 'button' : ff & FF.radio ? 'radio' : 'checkbox';
      const s = v instanceof PDFName ? v.decodeText() : null;
      f.value = s && s !== 'Off' ? s : null;
      f.unison = !!(ff & FF.unison);
    } else if (ft === 'Ch') {
      f.type = ff & FF.combo ? 'dropdown' : 'listbox';
      f.editable = f.type === 'dropdown' && !!(ff & FF.edit);
      f.multiSelect = !!(ff & FF.multiSelect);
      const opt = o.inherit(term, 'Opt');
      f.options = [];
      if (opt instanceof PDFArray) {
        for (const item of opt.asArray()) {
          const x = o.look(item);
          if (x instanceof PDFArray && x.size() >= 2)
            f.options.push({ value: o.str(x.get(0)) ?? '', label: o.str(x.get(1)) ?? '' });
          else {
            const t = o.str(x);
            if (t !== null) f.options.push({ value: t, label: t });
          }
        }
      }
      if (v instanceof PDFArray)
        f.value = v.asArray().flatMap((x) => {
          const s = o.str(x);
          return s === null ? [] : [s];
        });
      else {
        const one = o.str(v);
        f.value = one !== null && one !== '' ? [one] : [];
      }
    } else if (ft === 'Sig') {
      f.type = 'signature';
      f.signed = v instanceof PDFDict;
    }
    return f;
  };

  doc.getPages().forEach((page, pi) => {
    let annots: PDFArray | undefined;
    try {
      annots = o.array(page.node.get(N('Annots')));
    } catch {
      annots = undefined;
    }
    if (!annots) return;
    for (const item of annots.asArray()) {
      const w = o.dict(item);
      if (!w || o.look(w.get(N('Subtype'))) !== N('Widget')) continue;
      // The field: the widget itself when it has a name, else the parent it belongs to.
      const parent = o.dict(w.get(N('Parent')));
      const term = !w.get(N('T')) && parent ? parent : w;
      const name = qualifiedName(o, term);
      const nums = o.numbers(w.get(N('Rect')), NaN);
      if (nums.length < 4 || !nums.slice(0, 4).every(Number.isFinite)) {
        note(
          `A widget of “${readableName(name)}” on page ${pi + 1} has no usable position, so it is left as it is.`,
        );
        continue;
      }
      let f = byName.get(name);
      if (!f) {
        f = newField(term, name);
        byName.set(name, f);
        out.push(f);
      } else if (!f.terms.includes(term) && newField(term, name).type !== f.type) {
        // Fields of different kinds with one name (a malformed file): the first kind is kept.
        note(
          `“${f.label}” is used by fields of different kinds; only its ${f.type} fields can be filled here.`,
        );
        continue;
      }
      if (!f.terms.includes(term)) {
        f.terms.push(term);
        // Same-named fields: the field counts as signed if any of them holds a signature.
        if (f.type === 'signature' && o.inherit(term, 'V') instanceof PDFDict) f.signed = true;
      }
      if (f.widgetDicts.includes(w)) continue;
      const flags = o.num(w.get(N('F')), 0);
      const rect: Box = normalizeBox(nums);
      const mk = o.dict(w.get(N('MK')));
      const rot = mk ? o.num(mk.get(N('R')), 0) : 0;
      const wi: WidgetInfo = {
        page: pi,
        rect,
        hidden: !!(flags & 2) || !!(flags & 32),
        rotate: (((Math.round(rot / 90) * 90) % 360) + 360) % 360,
        state: null,
        label: null,
      };
      if (f.type === 'checkbox' || f.type === 'radio') {
        const state = onState(o, w);
        wi.state = state;
        // Acrobat names the states of duplicate choices by index into /Opt.
        const opt = o.inherit(term, 'Opt');
        const idx = /^\d+$/.test(state) ? +state : -1;
        wi.label =
          opt instanceof PDFArray && idx >= 0 && idx < opt.size()
            ? (o.str(opt.get(idx)) ?? state)
            : optionLabel(state);
      }
      f.widgets.push(wi);
      f.widgetDicts.push(w);
    }
  });

  for (const f of out) {
    if (f.type !== 'checkbox' && f.type !== 'radio') continue;
    const seen = new Set<string>();
    f.options = [];
    for (const w of f.widgets) {
      if (w.state === null || seen.has(w.state)) continue;
      seen.add(w.state);
      f.options.push({ value: w.state, label: w.label ?? w.state });
    }
    // A /V that no widget can show counts as none.
    if (typeof f.value === 'string' && !seen.has(f.value)) f.value = null;
  }

  // Signatures whose widget is on no page (invisible ones, or files that left it out of
  // /Annots) are still signatures: found through the field tree, they are kept like the others.
  if (acro) {
    const known = new Set<PDFDict>(out.flatMap((f) => f.terms));
    const visited = new Set<PDFDict>();
    const stack: [PDFDict | undefined, number][] = [];
    const top = o.array(acro.get(N('Fields')));
    if (top) for (const x of [...top.asArray()].reverse()) stack.push([o.dict(x), 0]);
    while (stack.length) {
      const [node, depth] = stack.pop() as [PDFDict | undefined, number];
      if (!node || visited.has(node) || depth > 32) continue;
      visited.add(node);
      if (
        !known.has(node) &&
        o.inherit(node, 'FT') === N('Sig') &&
        o.look(node.get(N('V'))) instanceof PDFDict
      ) {
        const name = qualifiedName(o, node);
        let sf = byName.get(name);
        // A different field with the same name (a malformed file) must not take the signature.
        if (!sf || sf.type !== 'signature') {
          sf = newField(node, name);
          if (!byName.has(name)) byName.set(name, sf);
          out.push(sf);
        }
        sf.terms.push(node);
        if (sf.type === 'signature') sf.signed = true;
      }
      const kids = o.array(node.get(N('Kids')));
      if (kids) for (const x of [...kids.asArray()].reverse()) stack.push([o.dict(x), depth + 1]);
    }
  }
  const sigFlags = acro ? o.num(acro.get(N('SigFlags')), 0) : 0;
  return {
    fields: out,
    acro,
    signed: out.some((f) => f.signed),
    signaturesExist: (sigFlags & 3) === 3,
    notes,
  };
}

/** The plain part of a field, for the page. */
export function fieldInfo(f: Field): FieldInfo {
  return {
    name: f.name,
    label: f.label,
    type: f.type,
    value: f.value,
    options: f.options,
    readOnly: f.readOnly,
    required: f.required,
    multiline: f.multiline,
    password: f.password,
    comb: f.comb,
    maxLength: f.maxLength,
    editable: f.editable,
    multiSelect: f.multiSelect,
    unison: f.unison,
    signed: f.signed,
    fontSize: f.fontSize,
    align: f.align,
    widgets: f.widgets,
  };
}
