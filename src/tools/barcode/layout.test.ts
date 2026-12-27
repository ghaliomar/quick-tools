import { describe, expect, it } from 'vitest';
import { encode } from './encode/index.ts';
import { ADDON_GAP, ADDON_QZ, BEARER, layout } from './layout.ts';
import type { Encoded, Format } from './types.ts';

const enc = (format: Format, value: string, addon = '') =>
  encode(format, value, { addon }) as Encoded;
const opts = { height: 50, showText: true, quiet: true, bearer: true };

describe('layout', () => {
  it('adds the quiet zones of the format', () => {
    const lay = layout('code128', enc('code128', 'ABC'), { ...opts, showText: false });
    expect(lay.qz).toEqual([10, 10]);
    expect(lay.W).toBe(10 + lay.len + 10);
    expect(lay.H).toBe(50);
    expect(lay.rects[0]?.[0]).toBe(10);
  });

  it('keeps room for EAN-13 and UPC digits outside the bars without quiet zones', () => {
    expect(layout('ean13', enc('ean13', '5901234123457'), { ...opts, quiet: false }).qz).toEqual([
      8, 0,
    ]);
    expect(layout('upca', enc('upca', '036000291452'), { ...opts, quiet: false }).qz).toEqual([
      6, 6,
    ]);
    expect(
      layout('upca', enc('upca', '036000291452'), { ...opts, quiet: false, showText: false }).qz,
    ).toEqual([0, 0]);
  });

  it('runs guard bars 5 modules into the digits', () => {
    const lay = layout('ean13', enc('ean13', '5901234123457'), opts);
    const heights = new Set(lay.rects.map((r) => r[3]));
    expect([...heights].sort()).toEqual([50, 55]);
    expect(lay.texts).toHaveLength(13);
    expect(lay.texts[0]).toMatchObject({ s: '5', anchor: 'end', x: 10 });
  });

  it('places an add-on 9 modules after the symbol with its digits above', () => {
    const e = enc('ean13', '5901234123457', '12');
    const lay = layout('ean13', e, opts);
    expect(lay.qz[1]).toBe(ADDON_GAP + 20 + ADDON_QZ);
    const addonBars = lay.rects.filter((r) => r[0] >= 11 + 95 + ADDON_GAP);
    expect(addonBars[0]?.[0]).toBe(11 + 95 + ADDON_GAP);
    expect(addonBars[0]?.[1]).toBe(8); // below the digits: round(0.72 × 9 + 2)
    expect(lay.texts.slice(-2).map((t) => t.s)).toEqual(['1', '2']);
  });

  it('frames ITF-14 with bearer bars that enclose the quiet zones', () => {
    const e = enc('itf14', '15400141288763');
    const framed = layout('itf14', e, { ...opts, quiet: false });
    expect(framed.qz).toEqual([10, 10]);
    expect(framed.W).toBe(10 + framed.len + 10 + 2 * BEARER);
    expect(framed.rects.slice(-4)).toEqual([
      [0, 0, framed.W, BEARER],
      [0, BEARER + 50, framed.W, BEARER],
      [0, BEARER, BEARER, 50],
      [framed.W - BEARER, BEARER, BEARER, 50],
    ]);
    const bare = layout('itf14', e, { ...opts, bearer: false, quiet: false });
    expect(bare.qz).toEqual([0, 0]);
  });

  it('centres other text under the bars', () => {
    const lay = layout('code39', enc('code39', 'AB'), opts);
    expect(lay.texts).toEqual([
      { s: 'AB', x: lay.W / 2, y: 50 + 0.35 * 9 + 0.72 * 9, size: 9, anchor: 'middle' },
    ]);
  });
});
