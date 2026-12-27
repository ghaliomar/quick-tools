import { describe, expect, it } from 'vitest';
import {
  boxRoom,
  changedValues,
  describeValue,
  fieldFontSize,
  formNote,
  listedFields,
  pageWidgets,
  typeName,
} from './fields';
import type { FieldInfo, WidgetInfo } from './types';

const widget = (rect: WidgetInfo['rect'], extra: Partial<WidgetInfo> = {}): WidgetInfo => ({
  page: 0,
  rect,
  hidden: false,
  rotate: 0,
  state: null,
  label: null,
  ...extra,
});
const field = (extra: Partial<FieldInfo>): FieldInfo => ({
  name: 'f',
  label: 'F',
  type: 'text',
  value: '',
  options: null,
  readOnly: false,
  required: false,
  multiline: false,
  password: false,
  comb: false,
  maxLength: null,
  editable: false,
  multiSelect: false,
  unison: false,
  signed: false,
  fontSize: 0,
  align: 0,
  widgets: [widget([0, 0, 100, 20])],
  ...extra,
});

describe('fields as the page shows them', () => {
  it('names kinds and values', () => {
    const box = field({ type: 'checkbox', options: [{ value: 'Yes', label: 'Yes' }] });
    expect(typeName(box)).toBe('checkbox');
    expect(describeValue(box, 'Yes')).toBe('checked');
    const choice = field({
      type: 'radio',
      options: [
        { value: '0', label: 'red' },
        { value: '1', label: 'green' },
      ],
    });
    expect(typeName(choice)).toBe('choice');
    expect(describeValue(choice, '1')).toBe('green');
    expect(describeValue(choice, null)).toBe('none chosen');
    expect(describeValue(field({ password: true }), 'x')).toBe('•••');
    expect(
      describeValue(field({ type: 'listbox', options: [{ value: 'a', label: 'A' }] }), ['a', 'b']),
    ).toBe('A, b');
    expect(describeValue(field({ type: 'signature', signed: true }), null)).toBe(
      'digitally signed',
    );
  });
  it('lists fields with a widget that shows, except buttons', () => {
    const fields = [
      field({ name: 'a' }),
      field({ name: 'b', type: 'button' }),
      field({ name: 'c', widgets: [widget([0, 0, 1, 1], { hidden: true })] }),
    ];
    expect(listedFields(fields).map((f) => f.name)).toEqual(['a']);
  });
  it('writes the note above the list', () => {
    expect(
      formNote({ xfa: 'none', fields: [field({ required: true }), field({ name: 'g' })] }),
    ).toBe(
      '2 fields, 1 required (marked *). Type straight into the page, or pick a field here to go to it.',
    );
    expect(formNote({ xfa: 'dynamic', fields: [] })).toMatch(/^This is a dynamic XFA form/);
    expect(formNote({ xfa: 'hybrid', fields: [field({})] })).toContain('also has an XFA');
    expect(formNote({ xfa: 'none', fields: [] })).toBe(
      'This PDF has no form fields. It can still be signed, and text can be added.',
    );
  });
  it('sizes field text as it is saved', () => {
    const f = field({});
    const w = widget([0, 0, 100, 20]);
    expect(fieldFontSize(f, w, { x: 0, y: 0, w: 100, h: 20 }, 0)).toBeCloseTo(12.4);
    expect(fieldFontSize({ ...f, fontSize: 9 }, w, { x: 0, y: 0, w: 100, h: 20 }, 0)).toBe(9);
    // Turned a quarter relative to the page, the field's height is its width on screen.
    expect(fieldFontSize(f, { ...w, rotate: 90 }, { x: 0, y: 0, w: 20, h: 100 }, 0)).toBeCloseTo(
      12.4,
    );
  });
  it('orders widgets top to bottom, then left to right, and measures room around boxes', () => {
    const m = [1, 0, 0, -1, 0, 800] as const;
    const fields = [
      field({ name: 'low', widgets: [widget([0, 100, 100, 120])] }),
      field({ name: 'right', widgets: [widget([200, 700, 300, 720])] }),
      field({ name: 'left', widgets: [widget([0, 702, 100, 722])] }),
      field({ name: 'box', type: 'checkbox', widgets: [widget([0, 650, 10, 660])] }),
    ];
    const items = pageWidgets(fields, 0, [...m]);
    expect(items.map((i) => i.field.name)).toEqual(['left', 'right', 'box', 'low']);
    const room = boxRoom(items);
    // 47 points down from the field above it.
    expect(room.get(items[2] as never)).toBe(47);
  });
  it('saves only the values that changed, and never those of read-only fields', () => {
    const fields = [
      field({ name: 'a', value: 'x' }),
      field({ name: 'b', value: 'y', readOnly: true }),
      field({ name: 'c', value: 'z' }),
    ];
    expect(changedValues(fields, { a: 'x', b: 'new', c: 'w' })).toEqual({ c: 'w' });
  });
});
