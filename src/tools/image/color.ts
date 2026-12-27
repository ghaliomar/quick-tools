// Converting pixels from the color space of their profile to sRGB. Output files carry no
// profile, and viewers show untagged images as sRGB, so wide-gamut photos (Display P3 from
// phones, Adobe RGB) would look dull without this. RGB profiles made of a matrix and three
// tone curves, and gray profiles, are converted: undo the curve, map the primaries to sRGB
// with a 3 by 3 matrix through XYZ, and apply the sRGB curve. Colors outside sRGB are clipped.

import type { Cicp } from './containers';
import { evalCurve, type Curve, type Profile } from './icc';

/** A 3 by 3 matrix, row by row. */
export type Mat3 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export function multiply(a: Mat3, b: Mat3): Mat3 {
  const at = (m: Mat3, i: number) => m[i] ?? 0;
  const m = (r: number, c: number) =>
    at(a, r * 3) * at(b, c) + at(a, r * 3 + 1) * at(b, 3 + c) + at(a, r * 3 + 2) * at(b, 6 + c);
  return [m(0, 0), m(0, 1), m(0, 2), m(1, 0), m(1, 1), m(1, 2), m(2, 0), m(2, 1), m(2, 2)];
}

export function invert(m: Mat3): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) throw new Error('Matrix cannot be inverted.');
  return [
    A / det,
    -(b * i - c * h) / det,
    (b * f - c * e) / det,
    B / det,
    (a * i - c * g) / det,
    -(a * f - c * d) / det,
    C / det,
    -(a * h - b * g) / det,
    (a * e - b * d) / det,
  ];
}

export function apply(m: Mat3, v: readonly [number, number, number]): [number, number, number] {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

/** Chromaticities (x, y) of red, green, blue and white. */
export interface Primaries {
  r: readonly [number, number];
  g: readonly [number, number];
  b: readonly [number, number];
  w: readonly [number, number];
}

const D65: readonly [number, number] = [0.3127, 0.329];
const D50_XYZ: readonly [number, number, number] = [0.9642, 1, 0.8249];

export const srgbPrimaries: Primaries = { r: [0.64, 0.33], g: [0.3, 0.6], b: [0.15, 0.06], w: D65 };
export const displayP3Primaries: Primaries = {
  r: [0.68, 0.32],
  g: [0.265, 0.69],
  b: [0.15, 0.06],
  w: D65,
};
export const bt2020Primaries: Primaries = {
  r: [0.708, 0.292],
  g: [0.17, 0.797],
  b: [0.131, 0.046],
  w: D65,
};

function xyzOf([x, y]: readonly [number, number]): [number, number, number] {
  return [x / y, 1, (1 - x - y) / y];
}

/** The matrix from linear RGB to XYZ (relative to the primaries' own white). */
export function rgbToXyz(p: Primaries): Mat3 {
  const [rx, ry, rz] = xyzOf(p.r);
  const [gx, gy, gz] = xyzOf(p.g);
  const [bx, by, bz] = xyzOf(p.b);
  const m: Mat3 = [rx, gx, bx, ry, gy, by, rz, gz, bz];
  const [sr, sg, sb] = apply(invert(m), xyzOf(p.w));
  return [rx * sr, gx * sg, bx * sb, ry * sr, gy * sg, by * sb, rz * sr, gz * sg, bz * sb];
}

const BRADFORD: Mat3 = [0.8951, 0.2664, -0.1614, -0.7502, 1.7135, 0.0367, 0.0389, -0.0685, 1.0296];

/** Bradford chromatic adaptation from one white (XYZ) to another. */
export function bradford(
  from: readonly [number, number, number],
  to: readonly [number, number, number],
): Mat3 {
  const s = apply(BRADFORD, from);
  const d = apply(BRADFORD, to);
  const scale: Mat3 = [d[0] / s[0], 0, 0, 0, d[1] / s[1], 0, 0, 0, d[2] / s[2]];
  return multiply(invert(BRADFORD), multiply(scale, BRADFORD));
}

/** Linear RGB to XYZ relative to D50, as ICC profiles store their colorants. */
export function rgbToD50(p: Primaries): Mat3 {
  return multiply(bradford(xyzOf(p.w), D50_XYZ), rgbToXyz(p));
}

const XYZ_D50_TO_SRGB = invert(rgbToD50(srgbPrimaries));

export function srgbToLinear(v: number): number {
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(v: number): number {
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

const SRGB_CURVE: Curve = {
  type: 'para',
  fn: 3,
  p: [2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045],
};

/** What converts 8-bit pixels to sRGB: one curve per channel, then a matrix in linear light. */
export interface Converter {
  /** Linear value for each 8-bit value, per channel. */
  luts: readonly [Float32Array, Float32Array, Float32Array];
  /** Linear source RGB to linear sRGB. */
  matrix: Mat3;
}

function lut(curve: Curve): Float32Array {
  const out = new Float32Array(256);
  for (let i = 0; i < 256; i++) out[i] = evalCurve(curve, i / 255);
  return out;
}

/** The conversion for a profile, or null when the profile is not one this tool converts. */
export function converterFor(profile: Profile): Converter | null {
  if (profile.kind === 'rgb') {
    const [r, g, b] = profile.curves;
    return { luts: [lut(r), lut(g), lut(b)], matrix: multiply(XYZ_D50_TO_SRGB, profile.toXyz) };
  }
  if (profile.kind === 'gray') {
    const l = lut(profile.curve);
    return { luts: [l, l, l], matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
  }
  return null;
}

let encodeTable: Uint8Array | null = null;
const ENCODE_STEPS = 65535;

/** 8-bit sRGB value for each of 65536 steps of linear light. */
function srgbEncodeTable(): Uint8Array {
  if (!encodeTable) {
    encodeTable = new Uint8Array(ENCODE_STEPS + 1);
    for (let i = 0; i <= ENCODE_STEPS; i++) {
      encodeTable[i] = Math.round(linearToSrgb(i / ENCODE_STEPS) * 255);
    }
  }
  return encodeTable;
}

/** Converts one 8-bit RGB color. */
export function convertColor(
  c: Converter,
  rgb: readonly [number, number, number],
): [number, number, number] {
  const table = srgbEncodeTable();
  const lin = apply(c.matrix, [
    c.luts[0][rgb[0]] ?? 0,
    c.luts[1][rgb[1]] ?? 0,
    c.luts[2][rgb[2]] ?? 0,
  ]);
  const enc = (v: number) => table[Math.round(Math.min(1, Math.max(0, v)) * ENCODE_STEPS)] ?? 0;
  return [enc(lin[0]), enc(lin[1]), enc(lin[2])];
}

/**
 * True when the conversion changes no color by more than one step, as for sRGB profiles and
 * their close copies. Such images are left as they are.
 */
export function isNearIdentity(c: Converter): boolean {
  const steps = [0, 32, 64, 96, 128, 160, 192, 224, 255];
  for (const r of steps) {
    for (const g of steps) {
      for (const b of steps) {
        const [R, G, B] = convertColor(c, [r, g, b]);
        if (Math.abs(R - r) > 1 || Math.abs(G - g) > 1 || Math.abs(B - b) > 1) return false;
      }
    }
  }
  return true;
}

/** Converts RGBA pixels in place. Alpha is left as it is. */
export function convertPixels(c: Converter, data: Uint8ClampedArray): void {
  const table = srgbEncodeTable();
  const [lr, lg, lb] = c.luts;
  const [m0, m1, m2, m3, m4, m5, m6, m7, m8] = c.matrix;
  const k = ENCODE_STEPS;
  for (let i = 0; i < data.length; i += 4) {
    const r = lr[data[i] ?? 0] ?? 0;
    const g = lg[data[i + 1] ?? 0] ?? 0;
    const b = lb[data[i + 2] ?? 0] ?? 0;
    let x = (m0 * r + m1 * g + m2 * b) * k;
    let y = (m3 * r + m4 * g + m5 * b) * k;
    let z = (m6 * r + m7 * g + m8 * b) * k;
    x = x < 0 ? 0 : x > k ? k : x;
    y = y < 0 ? 0 : y > k ? k : y;
    z = z < 0 ? 0 : z > k ? k : z;
    data[i] = table[(x + 0.5) | 0] ?? 0;
    data[i + 1] = table[(y + 0.5) | 0] ?? 0;
    data[i + 2] = table[(z + 0.5) | 0] ?? 0;
  }
}

/** Primaries for H.273 colour primaries code points that differ from sRGB, by code. */
const cicpPrimaries: Record<number, { primaries: Primaries; name: string }> = {
  9: { primaries: bt2020Primaries, name: 'BT.2020' },
  12: { primaries: displayP3Primaries, name: 'Display P3' },
};

/** Curves for H.273 transfer characteristics, by code. */
function cicpCurve(transfer: number): Curve | null {
  switch (transfer) {
    case 1: // BT.709
    case 2: // unspecified
    case 6: // BT.601
    case 13: // sRGB
    case 14: // BT.2020, 10 bits
    case 15: // BT.2020, 12 bits
      return SRGB_CURVE;
    case 4:
      return { type: 'gamma', gamma: 2.2 };
    case 5:
      return { type: 'gamma', gamma: 2.8 };
    case 8:
      return { type: 'gamma', gamma: 1 };
    default:
      return null;
  }
}

/**
 * The profile that CICP values describe, or null for sRGB (or unspecified) primaries with an
 * sRGB-like curve, which need no conversion.
 */
export function cicpProfile(cicp: Cicp): Profile | null {
  const curve = cicpCurve(cicp.transfer);
  const known = cicpPrimaries[cicp.primaries];
  const srgbLike = cicp.primaries === 1 || cicp.primaries === 2;
  if (curve === SRGB_CURVE && srgbLike) return null;
  if (!curve || (!known && !srgbLike)) {
    const hdr = cicp.transfer === 16 || cicp.transfer === 18;
    return {
      kind: 'unsupported',
      name: hdr ? 'HDR' : `CICP ${cicp.primaries}/${cicp.transfer}`,
      space: 'CICP',
    };
  }
  const p = known?.primaries ?? srgbPrimaries;
  return {
    kind: 'rgb',
    name: known?.name ?? 'sRGB primaries',
    toXyz: rgbToD50(p),
    curves: [curve, curve, curve],
  };
}
