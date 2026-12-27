import { pdfRectToView, type Matrix, type ViewRect } from './geometry';
import { autoFontSize, optionLabel } from './text';
import type { FieldInfo, FieldValue, FormInfo, WidgetInfo } from './types';

// The form as the page shows it: field kinds and values in words, the note above the field
// list, which fields have inputs on a page and in what order, and their font sizes.

const TYPE_NAMES: Record<FieldInfo['type'], string> = {
  text: 'text',
  checkbox: 'checkbox',
  radio: 'choice',
  dropdown: 'list',
  listbox: 'list',
  signature: 'signature field',
  button: 'button',
  unknown: 'field',
};

export function typeName(f: FieldInfo): string {
  return f.type === 'checkbox' && (f.options?.length ?? 0) > 1 ? 'choice' : TYPE_NAMES[f.type];
}

export const shownWidgets = (f: FieldInfo) => f.widgets.filter((w) => !w.hidden);

/** The fields listed beside the pages: everything but buttons, with a widget that shows. */
export const listedFields = (fields: readonly FieldInfo[]) =>
  fields.filter((f) => f.type !== 'button' && shownWidgets(f).length > 0);

/** The name shown for an option's export value. */
export function optionName(f: FieldInfo, value: string): string {
  const o = (f.options ?? []).find((x) => x.value === value);
  return o ? o.label || value : value;
}

/** A field's value in words, for the field list. */
export function describeValue(f: FieldInfo, v: FieldValue): string {
  if (f.type === 'checkbox' && (f.options?.length ?? 0) <= 1) return v ? 'checked' : 'not checked';
  if (f.type === 'signature') return f.signed ? 'digitally signed' : 'use “Sign here”';
  if (f.type === 'checkbox' || f.type === 'radio')
    return typeof v === 'string' ? optionName(f, v) : 'none chosen';
  if (Array.isArray(v)) return v.length ? v.map((x) => optionName(f, x)).join(', ') : 'empty';
  return v ? (f.password ? '•••' : String(v)) : 'empty';
}

/** The note above the field list. */
export function formNote(form: Pick<FormInfo, 'xfa' | 'fields'> & { notes?: string[] }): string {
  const list = listedFields(form.fields);
  const required = list.filter((f) => f.required).length;
  const parts: string[] = [];
  if (form.xfa === 'dynamic')
    parts.push(
      'This is a dynamic XFA form (made with Adobe LiveCycle Designer). Its pages are made by Adobe software, so it cannot be filled in or signed here. Open it in Adobe Acrobat Reader.',
    );
  else if (!list.length)
    parts.push('This PDF has no form fields. It can still be signed, and text can be added.');
  else
    parts.push(
      `${list.length} ${list.length === 1 ? 'field' : 'fields'}${required ? `, ${required} required (marked *)` : ''}. Type straight into the page, or pick a field here to go to it.`,
    );
  if (form.xfa === 'hybrid')
    parts.push(
      'It also has an XFA (Adobe LiveCycle) version, which is removed on saving, so PDF readers show the values filled in here.',
    );
  if (list.some((f) => f.type === 'signature' && !f.signed))
    parts.push(
      'Signature fields expect a digital signature; “Sign here” places a picture of a signature over them instead.',
    );
  if (list.some((f) => f.password))
    parts.push(
      'Password fields are saved as asterisks only: the password itself is not kept in the PDF.',
    );
  if (form.fields.some((f) => f.type === 'unknown'))
    parts.push('Some fields could not be read and are left as they are.');
  parts.push(...(form.notes ?? []));
  return parts.join(' ');
}

/** How far a widget's content is turned relative to the page. */
export const widgetTurn = (w: WidgetInfo, pageRotate: number) =>
  (((w.rotate - pageRotate) % 360) + 360) % 360;

/** The font size a field's text is drawn at in the saved PDF: its own, or the automatic one. */
export function fieldFontSize(f: FieldInfo, w: WidgetInfo, r: ViewRect, pageRotate: number) {
  const h = widgetTurn(w, pageRotate) % 180 ? r.w : r.h;
  return f.fontSize > 0 ? f.fontSize : autoFontSize(h, f.multiline || f.type === 'listbox');
}

export interface PageWidget {
  field: FieldInfo;
  /** Index of the field in the form. */
  fieldIndex: number;
  widget: WidgetInfo;
  /** Index of the widget in the field. */
  widgetIndex: number;
  rect: ViewRect;
}

/** The widgets that show on page `index`, in reading order: top to bottom, then left to right. */
export function pageWidgets(fields: readonly FieldInfo[], index: number, m: Matrix): PageWidget[] {
  const items: PageWidget[] = [];
  fields.forEach((field, fieldIndex) =>
    field.widgets.forEach((widget, widgetIndex) => {
      if (widget.page === index && !widget.hidden)
        items.push({ field, fieldIndex, widget, widgetIndex, rect: pdfRectToView(m, widget.rect) });
    }),
  );
  return items.sort((a, b) =>
    Math.abs(a.rect.y - b.rect.y) > 4 ? a.rect.y - b.rect.y : a.rect.x - b.rect.x,
  );
}

/**
 * How far each check box or radio button may grow before reaching another widget: the
 * distance from its center to the nearest other widget, in view units (Infinity when alone).
 */
export function boxRoom(items: readonly PageWidget[]): Map<PageWidget, number> {
  const out = new Map<PageWidget, number>();
  for (const it of items) {
    if (it.field.type !== 'checkbox' && it.field.type !== 'radio') continue;
    const r = it.rect;
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    let room = Infinity;
    for (const other of items) {
      if (other === it) continue;
      const q = other.rect;
      const dx = Math.max(0, Math.abs(cx - (q.x + q.w / 2)) - q.w / 2);
      const dy = Math.max(0, Math.abs(cy - (q.y + q.h / 2)) - q.h / 2);
      room = Math.min(room, Math.max(dx, dy));
    }
    out.set(it, room);
  }
  return out;
}

/** True when two values are the same. */
export const sameValue = (a: FieldValue | undefined, b: FieldValue | undefined) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The values that differ from the opened file, for saving. Read-only fields never change. */
export function changedValues(fields: readonly FieldInfo[], values: Record<string, FieldValue>) {
  const out: Record<string, FieldValue> = {};
  for (const f of fields)
    if (!f.readOnly && f.name in values && !sameValue(values[f.name], f.value))
      out[f.name] = values[f.name] ?? null;
  return out;
}

/** The option label a choice shows, decoded for hyperref names. */
export const choiceLabel = (label: string, value: string) => label || optionLabel(value);
