import {
  PDFBool,
  PDFDict,
  PDFName,
  PDFString,
  StandardFontEmbedder,
  StandardFonts,
  type PDFDocument,
  type PDFRef,
} from '@cantoo/pdf-lib';
import { autoFontSize, wrapLines } from '../../sign/text';
import type { FieldValue, WidgetInfo } from '../../sign/types';
import { fieldFont, unicodeMissing, type DrawFont, type FontOptions } from './fonts';
import { N, n4, Objects } from './objects';
import type { Field } from './read';

// Appearance streams: what a widget shows. Text and choice fields get a fresh look drawn with
// their own font, size, color, background and border; check boxes and radio buttons without a
// look for their state get one drawn from their /MK settings.

/** Draws text as a PNG of `width` by `height` points, for text no font here can draw. */
export type TextImage = (
  text: string,
  width: number,
  height: number,
  multiline: boolean,
) => Promise<Uint8Array | null>;

export interface AppearanceOptions extends FontOptions {
  textImage?: TextImage;
  /** The fields are drawn into the page afterwards, so readers will not draw them. */
  flatten?: boolean;
}

/** Documents with a field whose value could not be drawn here, for /NeedAppearances. */
export const undrawn = new WeakSet<PDFDocument>();

/** How a text or choice field shows a value. */
export type ShowMode = 'single' | 'multi' | 'comb' | 'list';

/** Password fields show this many asterisks whatever was typed, so not even the length is kept. */
export const PASSWORD_MASK = '********';

const ROT_MATRIX: Record<number, (w: number, h: number) => number[]> = {
  0: () => [1, 0, 0, 1, 0, 0],
  90: (w) => [0, 1, -1, 0, w, 0],
  180: (w, h) => [-1, 0, 0, -1, w, h],
  270: (_w, h) => [0, -1, 1, 0, 0, h],
};

/** The widget's box as its content sees it: turned by /MK /R. */
export function boxOf(wi: WidgetInfo): [number, number] {
  const w = wi.rect[2] - wi.rect[0];
  const h = wi.rect[3] - wi.rect[1];
  return wi.rotate % 180 ? [h, w] : [w, h];
}

/** A Form XObject for a widget, turned by /MK /R so that it lands upright in its /Rect. */
export function appearanceStream(
  o: Objects,
  wi: WidgetInfo,
  content: string,
  resources: Record<string, unknown> = {},
): PDFRef {
  const w = wi.rect[2] - wi.rect[0];
  const h = wi.rect[3] - wi.rect[1];
  const [bw, bh] = boxOf(wi);
  const matrix = (ROT_MATRIX[wi.rotate] ?? ROT_MATRIX[0])?.(w, h) ?? [1, 0, 0, 1, 0, 0];
  const dict = {
    Type: 'XObject',
    Subtype: 'Form',
    BBox: [0, 0, bw, bh],
    Matrix: matrix,
    Resources: resources,
  };
  return o.ctx.register(o.ctx.flateStream(content, dict as never));
}

/** A fill or stroke color operator for a color array, or null (an empty array is transparent). */
function colorOp(o: Objects, value: unknown, stroke: boolean): string | null {
  const arr = o.array(value as never);
  if (!arr) return null;
  const c = arr.asArray().map((x) => n4(o.num(x, 0)));
  if (c.length === 1) return `${c[0]} ${stroke ? 'G' : 'g'}`;
  if (c.length === 3) return `${c.join(' ')} ${stroke ? 'RG' : 'rg'}`;
  if (c.length === 4) return `${c.join(' ')} ${stroke ? 'K' : 'k'}`;
  return null;
}

/**
 * The widget's own background and border (/MK /BG and /BC; /BS width and style), drawn in a box
 * `bw` by `bh`. `inset` is how far text must stay from the edges.
 */
export function widgetFrame(o: Objects, w: PDFDict, bw: number, bh: number) {
  const mk = o.dict(w.get(N('MK')));
  if (!mk) return { ops: '', inset: 1 };
  const bg = colorOp(o, mk.get(N('BG')), false);
  const bc = colorOp(o, mk.get(N('BC')), true);
  const bs = o.dict(w.get(N('BS')));
  let width = 1;
  let style = 'S';
  let dash = '[3] 0 d';
  if (bs) {
    width = o.num(bs.get(N('W')), 1);
    const st = o.look(bs.get(N('S')));
    if (st instanceof PDFName) style = st.decodeText();
    const d = o.array(bs.get(N('D')));
    if (d?.size())
      dash = `[${d
        .asArray()
        .map((x) => n4(o.num(x, 3)))
        .join(' ')}] 0 d`;
  } else {
    const border = o.array(w.get(N('Border')));
    if (border && border.size() >= 3) width = o.num(border.get(2), 1);
  }
  const ops: string[] = [];
  if (bg) ops.push(bg, `0 0 ${n4(bw)} ${n4(bh)} re f`);
  const lw = bc ? width : 0;
  if (lw > 0 && bc) {
    ops.push(bc, `${n4(lw)} w`);
    if (style === 'D') ops.push(dash);
    if (style === 'U') ops.push(`0 ${n4(lw / 2)} m ${n4(bw)} ${n4(lw / 2)} l S`);
    else
      ops.push(
        `${n4(lw / 2)} ${n4(lw / 2)} ${n4(Math.max(0, bw - lw))} ${n4(Math.max(0, bh - lw))} re S`,
      );
  }
  const inset =
    lw > 0 && style !== 'U' ? Math.max(1, (style === 'B' || style === 'I' ? 2 : 1) * lw) : 1;
  return { ops: ops.length ? `q\n${ops.join('\n')}\nQ\n` : '', inset };
}

export interface TextLayout {
  align: number;
  color: string;
  maxLength: number | null;
}

/** Content that draws `lines` into a widget box `bw` by `bh` at font size `size`. */
export function textOps(
  font: DrawFont,
  f: TextLayout,
  lines: string[],
  bw: number,
  bh: number,
  size: number,
  mode: ShowMode,
  selected?: boolean[],
  inset = 1,
): string {
  const op = `/${font.name}`;
  const ops = [
    '/Tx BMC',
    'q',
    `${n4(inset)} ${n4(inset)} ${n4(Math.max(0, bw - 2 * inset))} ${n4(Math.max(0, bh - 2 * inset))} re W n`,
  ];
  const pad = inset + 1;
  const lh = size * 1.15;
  if (mode === 'list') {
    lines.forEach((t, i) => {
      const top = bh - inset - i * lh;
      if (top - lh < -lh) return;
      if (selected?.[i])
        ops.push(
          '0.6 0.75 0.85 rg',
          `${n4(inset)} ${n4(top - lh)} ${n4(bw - 2 * inset)} ${n4(lh)} re f`,
        );
      ops.push(
        'BT',
        `${op} ${n4(size)} Tf`,
        f.color,
        `${n4(pad)} ${n4(top - size * 0.95)} Td`,
        `${font.encode(t)} Tj`,
        'ET',
      );
    });
  } else if (mode === 'comb') {
    const cell = bw / (f.maxLength ?? 1);
    const chars = Array.from(lines[0] ?? '');
    ops.push('BT', `${op} ${n4(size)} Tf`, f.color);
    const y = Math.max(2, (bh - size) / 2 + size * 0.22);
    let lastX = 0;
    chars.forEach((ch, i) => {
      const x = i * cell + (cell - font.width(ch, size)) / 2;
      ops.push(`${n4(x - lastX)} ${i ? '0' : n4(y)} Td`, `${font.encode(ch)} Tj`);
      lastX = x;
    });
    ops.push('ET');
  } else {
    const multi = mode === 'multi';
    lines.forEach((t, i) => {
      const tw = font.width(t, size);
      const x = f.align === 1 ? (bw - tw) / 2 : f.align === 2 ? bw - pad - tw : pad;
      const y = multi
        ? bh - pad - size * 0.9 - i * lh
        : Math.max(pad, (bh - size) / 2 + size * 0.22);
      if (multi && y < -size) return;
      ops.push(
        'BT',
        `${op} ${n4(size)} Tf`,
        f.color,
        `${n4(x)} ${n4(y)} Td`,
        `${font.encode(t)} Tj`,
        'ET',
      );
    });
  }
  ops.push('Q', 'EMC');
  return ops.join('\n');
}

/** How a text or choice field shows `v`: its lines, mode and, for list boxes, which are chosen. */
export function shownValue(
  f: Pick<Field, 'type' | 'password' | 'comb' | 'multiline' | 'options'>,
  v: FieldValue,
): { lines: string[]; mode: ShowMode; selected?: boolean[] } {
  if (f.type === 'text') {
    const text = typeof v === 'string' ? v : '';
    if (f.password) return { lines: [text ? PASSWORD_MASK : ''], mode: 'single' };
    return { lines: [text], mode: f.comb ? 'comb' : f.multiline ? 'multi' : 'single' };
  }
  const arr = Array.isArray(v) ? v : [];
  const options = f.options ?? [];
  const labelOf = (x: string) => options.find((o) => o.value === x)?.label ?? x;
  if (f.type === 'dropdown') return { lines: [arr.map(labelOf).join(', ')], mode: 'single' };
  return {
    lines: options.map((o) => o.label),
    mode: 'list',
    selected: options.map((o) => arr.includes(o.value)),
  };
}

const setNormal = (o: Objects, w: PDFDict, ref: PDFRef) => {
  let ap = o.dict(w.get(N('AP')));
  if (!ap) {
    ap = o.ctx.obj({});
    w.set(N('AP'), ap);
  }
  ap.set(N('N'), ref);
};

/**
 * Gives each widget of `f` a fresh normal appearance showing `lines`. Returns notes for the
 * page, such as text drawn as a picture.
 */
export async function textAppearances(
  doc: PDFDocument,
  acro: PDFDict | null,
  f: Field,
  shown: { lines: string[]; mode: ShowMode; selected?: boolean[] },
  opts: AppearanceOptions,
): Promise<string[]> {
  const o = new Objects(doc.context);
  const { mode, selected } = shown;
  // Precomposed letters draw better than a letter and a combining mark, which pdf-lib places
  // without the font's positioning data.
  const lines = shown.lines.map((l) => l.normalize('NFC'));
  const notes: string[] = [];
  const text = lines.join('\n');
  const font = await fieldFont(doc, acro, f.da.font, text, opts);
  const size = f.da.size;
  const multiline = mode === 'multi' || mode === 'list';
  let drawn = 0;
  for (const [i, wi] of f.widgets.entries()) {
    const w = f.widgetDicts[i];
    if (!w) continue;
    const [bw, bh] = boxOf(wi);
    const sz = size > 0 ? size : autoFontSize(bh, multiline);
    const frame = widgetFrame(o, w, bw, bh);
    if (font) {
      const shownLines =
        mode === 'multi'
          ? wrapLines(text, bw - 2 * (frame.inset + 1), (s) => font.width(s, sz))
          : lines;
      const content =
        frame.ops +
        textOps(
          font,
          { ...f.da, align: f.align, maxLength: f.maxLength },
          shownLines,
          bw,
          bh,
          sz,
          mode,
          selected,
          frame.inset,
        );
      setNormal(o, w, appearanceStream(o, wi, content, { Font: { [font.name]: font.ref } }));
      drawn++;
    } else {
      const png = await opts.textImage?.(text, bw, bh, multiline);
      if (!png) {
        // The old look would show a value that is no longer there. The field keeps its
        // background and border, and readers are asked to draw its value (/NeedAppearances).
        setNormal(o, w, appearanceStream(o, wi, frame.ops));
        continue;
      }
      const img = await doc.embedPng(png);
      // Marked as variable text, like any field value. Some readers (macOS Preview) still draw
      // their own text over the picture in a fillable save.
      const content = `${frame.ops}/Tx BMC\nq ${n4(bw)} 0 0 ${n4(bh)} 0 0 cm /Im0 Do Q\nEMC`;
      setNormal(o, w, appearanceStream(o, wi, content, { XObject: { Im0: img.ref } }));
      drawn++;
    }
  }
  if (font && (font.changesDA || (size === 0 && multiline))) {
    // /DA follows what was drawn, so readers that redraw the field match it.
    const first = f.widgets[0];
    const auto = first ? autoFontSize(boxOf(first)[1], true) : 0;
    const daSize = size > 0 || !multiline ? size : auto;
    const da = `/${font.name} ${n4(daSize)} Tf ${f.da.color}`;
    for (const t of f.terms) t.set(N('DA'), PDFString.of(da));
  }
  if (!font) {
    const missing = await unicodeMissing(opts.unicodeFont, text);
    const chars = missing.slice(0, 12).join(' ');
    if (drawn)
      notes.push(
        `“${f.label}” has characters no font here can draw as text (${chars}), so its look is a picture of the text. The value itself is saved as typed.`,
      );
    else if (f.widgets.length && opts.flatten)
      notes.push(
        `“${f.label}” has characters that cannot be drawn here (${chars}), so the flattened page shows the field empty.`,
      );
    else if (f.widgets.length) {
      undrawn.add(doc);
      acro?.set(N('NeedAppearances'), PDFBool.True);
      notes.push(
        `“${f.label}” has characters that cannot be drawn here (${chars}). The value is saved as typed, and the PDF asks readers to draw it when they open the file.`,
      );
    }
  }
  return notes;
}

let zapf: { widths: Map<number, number> } | null = null;

/** Width of a ZapfDingbats character, in thousandths of the font size. */
function zapfWidth(ch: string): number {
  if (!zapf) {
    const e = StandardFontEmbedder.for(StandardFonts.ZapfDingbats as never);
    const widths = new Map<number, number>();
    for (const cp of e.encoding.supportedCodePoints) {
      const g = e.encoding.encodeUnicodeCodePoint(cp);
      widths.set(g.code, e.font.getWidthOfGlyph(g.name) ?? 800);
    }
    zapf = { widths };
  }
  return zapf.widths.get(ch.charCodeAt(0)) ?? 800;
}

const zapfFonts = new WeakMap<PDFDocument, PDFRef>();

/**
 * A check box or radio button look drawn from the widget's own /MK: its background and border,
 * and when on, its /CA character in ZapfDingbats (a check, or a dot for radio buttons).
 */
export function markAppearance(
  doc: PDFDocument,
  f: Pick<Field, 'type' | 'da'>,
  wi: WidgetInfo,
  w: PDFDict,
  on: boolean,
): PDFRef {
  const o = new Objects(doc.context);
  const [bw, bh] = boxOf(wi);
  const radio = f.type === 'radio';
  const ops: string[] = [];
  const mk = o.dict(w.get(N('MK')));
  const bg = mk ? colorOp(o, mk.get(N('BG')), false) : null;
  const bc = mk ? colorOp(o, mk.get(N('BC')), true) : null;
  const bs = o.dict(w.get(N('BS')));
  const lw = bc ? (bs ? o.num(bs.get(N('W')), 1) : 1) : 0;
  if (radio) {
    const r = Math.min(bw, bh) / 2;
    const cx = bw / 2;
    const cy = bh / 2;
    const circle = (rr: number) => {
      const k = rr * 0.5523;
      const curves = [
        [cx + rr, cy + k, cx + k, cy + rr, cx, cy + rr],
        [cx - k, cy + rr, cx - rr, cy + k, cx - rr, cy],
        [cx - rr, cy - k, cx - k, cy - rr, cx, cy - rr],
        [cx + k, cy - rr, cx + rr, cy - k, cx + rr, cy],
      ];
      return [`${n4(cx + rr)} ${n4(cy)} m`, ...curves.map((c) => `${c.map(n4).join(' ')} c`)].join(
        '\n',
      );
    };
    if (bg) ops.push(bg, circle(r), 'f');
    if (lw > 0 && bc) ops.push(bc, `${n4(lw)} w`, circle(Math.max(0, r - lw / 2)), 'S');
  } else {
    if (bg) ops.push(bg, `0 0 ${n4(bw)} ${n4(bh)} re f`);
    if (lw > 0 && bc)
      ops.push(
        bc,
        `${n4(lw)} w`,
        `${n4(lw / 2)} ${n4(lw / 2)} ${n4(Math.max(0, bw - lw))} ${n4(Math.max(0, bh - lw))} re S`,
      );
  }
  let resources: Record<string, unknown> = {};
  if (on) {
    const ca = mk ? o.str(mk.get(N('CA'))) : null;
    const code = ca?.length === 1 ? ca.charCodeAt(0) : 0;
    const ch = ca && code > 32 && code < 256 ? ca : radio ? 'l' : '4';
    const inner = Math.min(bw, bh) - 2 * Math.max(1, lw);
    const size = f.da.size > 0 ? f.da.size : Math.max(1, inner * (radio ? 0.5 : 0.8));
    const gw = (zapfWidth(ch) / 1000) * size;
    let ref = zapfFonts.get(doc);
    if (!ref) {
      ref = o.ctx.register(o.ctx.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'ZapfDingbats' }));
      zapfFonts.set(doc, ref);
    }
    resources = { Font: { ZaDb: ref } };
    ops.push(
      'BT',
      `/ZaDb ${n4(size)} Tf`,
      f.da.color,
      `${n4((bw - gw) / 2)} ${n4((bh - size * 0.69) / 2)} Td`,
      `(${ch.replace(/[()\\]/g, '\\$&')}) Tj`,
      'ET',
    );
  }
  return appearanceStream(o, wi, ops.length ? `q\n${ops.join('\n')}\nQ` : '', resources);
}

/** True when the normal appearance dictionary of `w` has a look for `state`. */
export function hasLook(o: Objects, w: PDFDict, state: string): boolean {
  const nd = o.look(o.dict(w.get(N('AP')))?.get(N('N')));
  return nd instanceof PDFDict && !!o.stream(nd.get(N(state)));
}
