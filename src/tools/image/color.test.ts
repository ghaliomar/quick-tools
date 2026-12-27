import { describe, expect, it } from 'vitest';
import { fixture } from '../../../tests/fixtures/image/files.ts';
import {
  cicpProfile,
  convertColor,
  converterFor,
  convertPixels,
  invert,
  isNearIdentity,
  linearToSrgb,
  multiply,
  rgbToD50,
  srgbPrimaries,
  srgbToLinear,
  type Mat3,
} from './color';
import { inspect } from './containers';
import { parseIcc, type Profile } from './icc';

// RGB to XYZ (D65) for Display P3 and sRGB, as published (Display P3 by Apple, with the DCI-P3
// primaries and a D65 white; sRGB by IEC 61966-2-1).
const P3_TO_XYZ: Mat3 = [
  0.4865709, 0.2656677, 0.1982173, 0.2289746, 0.6917385, 0.0792869, 0, 0.0451134, 1.0439444,
];
const SRGB_TO_XYZ: Mat3 = [
  0.4124564, 0.3575761, 0.1804375, 0.2126729, 0.7151522, 0.072175, 0.0193339, 0.119192, 0.9503041,
];
const reference = multiply(invert(SRGB_TO_XYZ), P3_TO_XYZ);

/** The reference conversion of one 8-bit Display P3 color, clipped and rounded. */
function referenceColor(rgb: readonly [number, number, number]): number[] {
  const lin = rgb.map((v) => srgbToLinear(v / 255));
  const out = [0, 1, 2].map(
    (r) =>
      (reference[r * 3] ?? 0) * (lin[0] ?? 0) +
      (reference[r * 3 + 1] ?? 0) * (lin[1] ?? 0) +
      (reference[r * 3 + 2] ?? 0) * (lin[2] ?? 0),
  );
  return out.map((v) => Math.round(linearToSrgb(Math.min(1, Math.max(0, v))) * 255));
}

function rgbProfile(profile: Profile) {
  const converter = converterFor(profile);
  if (!converter) throw new Error('no converter');
  return converter;
}

describe('Display P3 to sRGB', () => {
  const testProfile = parseIcc(fixture('p3.icc'));
  const appleIcc = inspect(fixture('p3.jpg')).icc;
  if (!appleIcc) throw new Error('p3.jpg has no profile');
  const appleProfile = parseIcc(appleIcc);

  it('reference matrix is the published one', () => {
    const expected = [1.2249, -0.2247, 0, -0.042, 1.0419, 0, -0.0197, -0.0786, 1.0979];
    reference.forEach((v, i) => expect(v).toBeCloseTo(expected[i] ?? 0, 2));
  });

  it.each([
    ['a profile built from the published primaries', testProfile, 3e-4],
    ["Apple's Display P3 profile", appleProfile, 2e-3],
  ])('matches the reference for %s', (_, profile, tolerance) => {
    const { matrix } = rgbProfile(profile);
    matrix.forEach((v, i) => expect(Math.abs(v - (reference[i] ?? 0))).toBeLessThan(tolerance));
  });

  it.each([
    [255, 255, 255],
    [128, 128, 128],
    [64, 64, 64],
    [1, 1, 1],
    [0, 0, 0],
  ] as const)('leaves white, grey and black unchanged: %i, %i, %i', (...rgb) => {
    expect(convertColor(rgbProfile(testProfile), rgb)).toEqual([...rgb]);
    expect(convertColor(rgbProfile(appleProfile), rgb)).toEqual([...rgb]);
  });

  it.each([
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [200, 100, 50],
    [30, 180, 120],
    [90, 60, 220],
    [250, 240, 10],
  ] as const)('converts %i, %i, %i like the reference, clipping outside sRGB', (...rgb) => {
    const got = convertColor(rgbProfile(testProfile), rgb);
    const want = referenceColor(rgb);
    got.forEach((v, i) => expect(Math.abs(v - (want[i] ?? 0))).toBeLessThanOrEqual(1));
  });

  it('converts pixels in place and leaves alpha alone', () => {
    const data = new Uint8ClampedArray([255, 0, 0, 10, 128, 128, 128, 255]);
    convertPixels(rgbProfile(testProfile), data);
    expect([...data]).toEqual([255, 0, 0, 10, 128, 128, 128, 255]);
    const mid = new Uint8ClampedArray([200, 100, 50, 77]);
    convertPixels(rgbProfile(testProfile), mid);
    expect([...mid.slice(0, 3)]).toEqual(convertColor(rgbProfile(testProfile), [200, 100, 50]));
    expect(mid[3]).toBe(77);
  });

  it('is not an identity', () => {
    expect(isNearIdentity(rgbProfile(testProfile))).toBe(false);
  });
});

describe('profiles that need no conversion', () => {
  it('treats sRGB as an identity', () => {
    const srgb: Profile = {
      kind: 'rgb',
      name: 'sRGB',
      toXyz: rgbToD50(srgbPrimaries),
      curves: [
        { type: 'para', fn: 3, p: [2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045] },
        { type: 'para', fn: 3, p: [2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045] },
        { type: 'para', fn: 3, p: [2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045] },
      ],
    };
    expect(isNearIdentity(rgbProfile(srgb))).toBe(true);
  });

  it('converts gray profiles by their curve', () => {
    const linear = rgbProfile({
      kind: 'gray',
      name: 'Linear gray',
      curve: { type: 'gamma', gamma: 1 },
    });
    expect(convertColor(linear, [128, 128, 128])).toEqual([188, 188, 188]);
  });

  it('has no converter for CMYK and lookup-table profiles', () => {
    expect(converterFor({ kind: 'unsupported', name: 'CMYK', space: 'CMYK' })).toBeNull();
  });
});

describe('cicpProfile', () => {
  it('needs no conversion for sRGB and unspecified values', () => {
    expect(cicpProfile({ primaries: 1, transfer: 13, matrix: 6, fullRange: true })).toBeNull();
    expect(cicpProfile({ primaries: 2, transfer: 2, matrix: 6, fullRange: true })).toBeNull();
    expect(cicpProfile({ primaries: 1, transfer: 1, matrix: 1, fullRange: false })).toBeNull();
  });

  it('describes Display P3 with the sRGB curve', () => {
    const profile = cicpProfile({ primaries: 12, transfer: 13, matrix: 6, fullRange: true });
    expect(profile).toMatchObject({ kind: 'rgb', name: 'Display P3' });
    if (!profile) return;
    const { matrix } = rgbProfile(profile);
    matrix.forEach((v, i) => expect(Math.abs(v - (reference[i] ?? 0))).toBeLessThan(1e-3));
  });

  it('leaves HDR (PQ and HLG) unconverted', () => {
    expect(cicpProfile({ primaries: 9, transfer: 16, matrix: 9, fullRange: false })).toMatchObject({
      kind: 'unsupported',
      name: 'HDR',
    });
  });
});
