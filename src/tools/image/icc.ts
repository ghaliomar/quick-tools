// Reading ICC color profiles: the parts needed to convert RGB matrix-and-curve profiles (such as
// Display P3 and Adobe RGB) and gray profiles to sRGB.

import type { Mat3 } from './color';

/** A tone curve that maps an encoded value in 0 to 1 to a linear value in 0 to 1. */
export type Curve =
  | { type: 'gamma'; gamma: number }
  | { type: 'table'; values: Float64Array }
  /** ICC parametric curve: g, a, b, c, d, e, f (unused ones are left at their neutral value). */
  | { type: 'para'; fn: number; p: readonly number[] };

export type Profile =
  | { kind: 'rgb'; name: string; toXyz: Mat3; curves: readonly [Curve, Curve, Curve] }
  | { kind: 'gray'; name: string; curve: Curve }
  /** A profile this tool does not convert, such as CMYK or one made of lookup tables. */
  | { kind: 'unsupported'; name: string; space: string };

function ascii(bytes: Uint8Array, start: number, length: number): string {
  let s = '';
  for (let i = start; i < start + length && i < bytes.length; i++) {
    s += String.fromCharCode(bytes[i] ?? 0);
  }
  return s;
}

function s15(view: DataView, at: number): number {
  return view.getInt32(at) / 65536;
}

/** The curve stored at `at` (a `curv` or `para` element), or null when it cannot be read. */
export function readCurve(view: DataView, at: number, size: number): Curve | null {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  const type = ascii(bytes, at, 4);
  if (type === 'curv') {
    const count = view.getUint32(at + 8);
    if (12 + count * 2 > size) return null;
    if (count === 0) return { type: 'gamma', gamma: 1 };
    if (count === 1) return { type: 'gamma', gamma: view.getUint16(at + 12) / 256 };
    const values = new Float64Array(count);
    for (let i = 0; i < count; i++) values[i] = view.getUint16(at + 12 + i * 2) / 65535;
    return { type: 'table', values };
  }
  if (type === 'para') {
    const fn = view.getUint16(at + 8);
    const counts = [1, 3, 4, 5, 7];
    const n = counts[fn];
    if (n === undefined || 12 + n * 4 > size) return null;
    const p: number[] = [];
    for (let i = 0; i < n; i++) p.push(s15(view, at + 12 + i * 4));
    return { type: 'para', fn, p };
  }
  return null;
}

/** Linear value for an encoded value `x` in 0 to 1. */
export function evalCurve(curve: Curve, x: number): number {
  switch (curve.type) {
    case 'gamma':
      return Math.pow(x, curve.gamma);
    case 'table': {
      const v = curve.values;
      const pos = x * (v.length - 1);
      const i = Math.min(Math.floor(pos), v.length - 2);
      const t = pos - i;
      return (v[i] ?? 0) * (1 - t) + (v[i + 1] ?? 0) * t;
    }
    case 'para': {
      const [g = 1, a = 1, b = 0, c = 0, d = 0, e = 0, f = 0] = curve.p;
      const pow = (base: number) => (base > 0 ? Math.pow(base, g) : 0);
      switch (curve.fn) {
        case 0:
          return pow(x);
        case 1:
          return x >= -b / a ? pow(a * x + b) : 0;
        case 2:
          return x >= -b / a ? pow(a * x + b) + c : c;
        case 3:
          return x >= d ? pow(a * x + b) : c * x;
        default:
          return x >= d ? pow(a * x + b) + e : c * x + f;
      }
    }
  }
}

/** The profile's description (`desc` as text or `mluc`), or ''. */
function description(bytes: Uint8Array, view: DataView, at: number, size: number): string {
  const type = ascii(bytes, at, 4);
  if (type === 'desc') {
    const length = view.getUint32(at + 8);
    return ascii(bytes, at + 12, Math.min(length, size - 12)).replace(/\0.*$/s, '');
  }
  if (type === 'mluc') {
    const records = view.getUint32(at + 8);
    if (records === 0) return '';
    const length = view.getUint32(at + 20);
    const offset = view.getUint32(at + 24);
    if (offset + length > size) return '';
    let s = '';
    for (let i = 0; i + 1 < length; i += 2)
      s += String.fromCharCode(view.getUint16(at + offset + i));
    return s.replace(/\0.*$/s, '');
  }
  return '';
}

/** Reads an ICC profile. Throws when the bytes are not a profile. */
export function parseIcc(bytes: Uint8Array): Profile {
  if (bytes.length < 132 || ascii(bytes, 36, 4) !== 'acsp') throw new Error('Not an ICC profile.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const space = ascii(bytes, 16, 4).trim();
  const count = view.getUint32(128);
  const tags = new Map<string, { at: number; size: number }>();
  for (let i = 0; i < count; i++) {
    const entry = 132 + i * 12;
    if (entry + 12 > bytes.length) break;
    const at = view.getUint32(entry + 4);
    const size = view.getUint32(entry + 8);
    if (at + size > bytes.length || size < 8) continue;
    tags.set(ascii(bytes, entry, 4), { at, size });
  }
  const desc = tags.get('desc');
  const name = desc ? description(bytes, view, desc.at, desc.size).trim() : '';
  const curve = (sig: string) => {
    const tag = tags.get(sig);
    return tag ? readCurve(view, tag.at, tag.size) : null;
  };
  const xyz = (sig: string): [number, number, number] | null => {
    const tag = tags.get(sig);
    if (!tag || tag.size < 20 || ascii(bytes, tag.at, 4) !== 'XYZ ') return null;
    return [s15(view, tag.at + 8), s15(view, tag.at + 12), s15(view, tag.at + 16)];
  };

  if (space === 'RGB') {
    const r = xyz('rXYZ');
    const g = xyz('gXYZ');
    const b = xyz('bXYZ');
    const rc = curve('rTRC');
    const gc = curve('gTRC');
    const bc = curve('bTRC');
    if (r && g && b && rc && gc && bc) {
      const toXyz: Mat3 = [r[0], g[0], b[0], r[1], g[1], b[1], r[2], g[2], b[2]];
      return { kind: 'rgb', name, toXyz, curves: [rc, gc, bc] };
    }
  } else if (space === 'GRAY') {
    const k = curve('kTRC');
    if (k) return { kind: 'gray', name, curve: k };
  }
  return { kind: 'unsupported', name, space };
}
