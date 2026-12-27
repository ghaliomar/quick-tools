import { describe, expect, it } from 'vitest';
import { BATCH_KEY, defaultState, parseSaved, savedList, STORAGE_KEY, toSaved } from './state.ts';

/** State as the page saved it before the port. */
const legacy = {
  format: 'ean13',
  data: { ean13: '590123412345', code128: 'Hello', nope: 'x' },
  sizes: { ean13: { x: 0.3, h: 20 }, code39: { x: -1, h: 5 } },
  addon: { ean13: '12' },
  fields: {
    showText: false,
    quiet: true,
    fg: '#003366',
    bg: '#FFFFCC',
    transparent: false,
    dpi: '600',
    c39check: true,
    bearer: false,
    sheet: 'custom',
    copies: '3',
    startAt: '5',
    skipBad: false,
    outlines: true,
    paper: 'letter',
    cols: '2',
    rows: '4',
    lw: '90',
    lh: '50',
    mt: '10',
    ml: '5',
    gx: '0',
    gy: '',
  },
};

describe('saved state', () => {
  it('uses the old keys', () => {
    expect(STORAGE_KEY).toBe('quick-tools:barcode');
    expect(BATCH_KEY).toBe('quick-tools:barcode:batch');
  });

  it('reads what the page saved before the port', () => {
    const s = parseSaved(legacy);
    expect(s.format).toBe('ean13');
    expect(s.data).toEqual({ ean13: '590123412345', code128: 'Hello' });
    expect(s.sizes).toEqual({ ean13: { x: 0.3, h: 20 } });
    expect(s.addon).toEqual({ ean13: '12' });
    expect(s).toMatchObject({
      showText: false,
      fg: '#003366',
      bg: '#ffffcc',
      dpi: 600,
      c39check: true,
      bearer: false,
      sheet: 'custom',
      copies: 3,
      startAt: 5,
      skipBad: false,
      outlines: true,
    });
    expect(s.geometry).toEqual({
      paper: 'letter',
      cols: 2,
      rows: 4,
      lw: 90,
      lh: 50,
      mt: 10,
      ml: 5,
      gx: 0,
      gy: null,
    });
  });

  it('writes the same shape back', () => {
    const s = parseSaved(legacy);
    const saved = toSaved(s, '590123412345', { x: 0.3, h: 20 });
    expect(saved.fields).toEqual({ ...legacy.fields, bg: '#ffffcc' });
    expect(saved.data).toEqual({ ean13: '590123412345', code128: 'Hello' });
    expect(saved.sizes).toEqual({ ean13: { x: 0.3, h: 20 } });
    expect(parseSaved(JSON.parse(JSON.stringify(saved)))).toEqual(s);
  });

  it('falls back to defaults for missing or broken values', () => {
    expect(parseSaved(null, 'en-US')).toEqual(defaultState('en-US'));
    const s = parseSaved({
      format: 'qr',
      fields: { dpi: '72', fg: 'red', sheet: 'nope', cols: '9', copies: '0' },
    });
    expect(s.format).toBe('code128');
    expect(s.dpi).toBe(300);
    expect(s.fg).toBe('#000000');
    expect(s.sheet).toBe('l7160');
    expect(s.geometry.cols).toBe(3); // an unknown sheet brings back the default layout
    expect(s.copies).toBe(1);
  });

  it('applies a saved preset’s fields', () => {
    const s = parseSaved({ fields: { sheet: 'l7651' } });
    expect(s.sheet).toBe('l7651');
    expect(s.geometry.cols).toBe(3); // the old page took the layout from the saved fields
  });

  it('reads the label list from its own key, or from fields.batch', () => {
    expect(savedList('a\nb', { fields: { batch: 'old' } })).toBe('a\nb');
    expect(savedList('', { fields: { batch: 'old' } })).toBe('');
    expect(savedList(null, { fields: { batch: 'old' } })).toBe('old');
    expect(savedList(null, null)).toBe('');
  });
});
