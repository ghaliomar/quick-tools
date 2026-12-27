import { describe, expect, it } from 'vitest';
import { fixture } from '../../../tests/fixtures/image/files.ts';
import { evalCurve, parseIcc, readCurve, type Curve } from './icc';

describe('parseIcc', () => {
  it('reads a matrix-and-curve RGB profile', () => {
    const profile = parseIcc(fixture('p3.icc'));
    expect(profile.kind).toBe('rgb');
    if (profile.kind !== 'rgb') return;
    expect(profile.name).toBe('Display P3 (test)');
    // rXYZ, gXYZ and bXYZ are the matrix columns; their sum is the D50 white.
    const [a, b, c, d, e, f, g, h, i] = profile.toXyz;
    expect(a + b + c).toBeCloseTo(0.9642, 3);
    expect(d + e + f).toBeCloseTo(1, 3);
    expect(g + h + i).toBeCloseTo(0.8249, 3);
    expect(evalCurve(profile.curves[0], 0.5)).toBeCloseTo(0.214, 3);
  });

  it('marks CMYK and lookup-table profiles as unsupported', () => {
    const cmyk = fixture('p3.icc');
    cmyk.set([0x43, 0x4d, 0x59, 0x4b], 16);
    expect(parseIcc(cmyk)).toMatchObject({ kind: 'unsupported', space: 'CMYK' });
    const lut = fixture('p3.icc');
    // Rename the rXYZ tag, as a profile made of lookup tables has none.
    const at = [...lut.keys()].find((k) => lut[k] === 0x72 && lut[k + 1] === 0x58 && k > 128);
    if (at === undefined) throw new Error('no rXYZ tag');
    lut.set([0x41, 0x32, 0x42, 0x30], at);
    expect(parseIcc(lut)).toMatchObject({ kind: 'unsupported', space: 'RGB' });
  });

  it('rejects bytes that are not a profile', () => {
    expect(() => parseIcc(new Uint8Array(200))).toThrow(/Not an ICC profile/);
  });
});

describe('curves', () => {
  function curveBytes(type: string, body: number[]): DataView {
    const bytes = new Uint8Array(8 + body.length);
    for (let i = 0; i < 4; i++) bytes[i] = type.charCodeAt(i);
    bytes.set(body, 8);
    return new DataView(bytes.buffer);
  }

  it('reads curv as identity, gamma and table', () => {
    const identity = curveBytes('curv', [0, 0, 0, 0]);
    expect(readCurve(identity, 0, 12)).toEqual({ type: 'gamma', gamma: 1 });
    const gamma = curveBytes('curv', [0, 0, 0, 1, 0x02, 0x33]);
    const g = readCurve(gamma, 0, 14) as Curve;
    expect(g).toEqual({ type: 'gamma', gamma: 0x233 / 256 });
    const table = curveBytes('curv', [0, 0, 0, 3, 0, 0, 0x40, 0, 0xff, 0xff]);
    const t = readCurve(table, 0, 18) as Curve;
    expect(evalCurve(t, 0.5)).toBeCloseTo(0x4000 / 65535, 6);
    expect(evalCurve(t, 0.75)).toBeCloseTo((0x4000 / 65535 + 1) / 2, 6);
  });

  it('evaluates the five parametric curve types', () => {
    expect(evalCurve({ type: 'para', fn: 0, p: [2] }, 0.5)).toBeCloseTo(0.25);
    expect(evalCurve({ type: 'para', fn: 1, p: [1, 2, -0.5] }, 0.2)).toBe(0);
    expect(evalCurve({ type: 'para', fn: 2, p: [1, 2, -0.5, 0.1] }, 0.5)).toBeCloseTo(0.6);
    const srgb: Curve = {
      type: 'para',
      fn: 3,
      p: [2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045],
    };
    expect(evalCurve(srgb, 0.04)).toBeCloseTo(0.04 / 12.92, 6);
    expect(evalCurve(srgb, 1)).toBeCloseTo(1, 6);
    expect(evalCurve({ type: 'para', fn: 4, p: [1, 1, 0, 0.5, 0.5, 0.1, 0.2] }, 0.25)).toBeCloseTo(
      0.325,
    );
  });
});
