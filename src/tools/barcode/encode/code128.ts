// Code 128 with the fewest symbols: dynamic programming over code sets A, B and C.

import type { Encoding } from '../types.ts';
import { widthsToBits } from './check.ts';

/** Symbol widths (bar, space, bar, space, bar, space) for values 0 to 106; 106 is STOP. */
export const C128 = (
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 ' +
  '221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 ' +
  '221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 ' +
  '212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 ' +
  '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 ' +
  '231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 ' +
  '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 ' +
  '112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 ' +
  '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 ' +
  '214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 ' +
  '114131 311141 411131 211412 211214 211232 2331112'
).split(' ');

/** Code sets: 0 = A, 1 = B, 2 = C. */
type CodeSet = 0 | 1 | 2;
const SETS: readonly CodeSet[] = [0, 1, 2];
/** START A, START B, START C. */
export const START = [103, 104, 105] as const;
export const SHIFT = 98;
/** The symbol that switches to set A, B or C. */
export const CODE_TO = [101, 100, 99] as const;
/** Stands for the FNC1 symbol (value 102 in every code set) in a list of character codes. */
export const FNC1 = 256;

const INF = 1e9;

function inSet(set: CodeSet, code: number): boolean {
  if (set === 0) return code < 96;
  if (set === 1) return code >= 32 && code < 128;
  return false;
}

function valueIn(set: CodeSet, code: number): number {
  return set === 0 ? (code < 32 ? code + 64 : code - 32) : code - 32;
}

const isDigit = (c: number | undefined) => c !== undefined && c >= 48 && c <= 57;

type Step = 'fnc1' | 'C' | 'char' | 'shift';

/**
 * The symbol values for a string, or for a list of character codes in which
 * FNC1 (256) stands for the FNC1 symbol: start, data, check and stop. Returns
 * null when a character cannot be encoded.
 */
export function code128Values(s: string | readonly number[]): number[] | null {
  const codes = typeof s === 'string' ? Array.from(s, (_, i) => s.charCodeAt(i)) : s.slice();
  const n = codes.length;
  const code = (i: number) => codes[i] ?? -1;
  // f[i][set]: fewest symbols for codes[i..] when currently in `set`.
  const f: number[][] = [];
  const how: [number, Step | undefined, CodeSet][][] = [];
  for (let i = 0; i <= n; i++) {
    f.push([INF, INF, INF]);
    how.push([]);
  }
  f[n] = [0, 0, 0];
  const cost = (i: number, set: CodeSet) => f[i]?.[set] ?? INF;
  // Encodes the next character(s) without switching: [cost, step].
  const stay = (i: number, set: CodeSet): [number, Step?] => {
    if (code(i) === FNC1) return [1 + cost(i + 1, set), 'fnc1']; // FNC1 is in all three sets
    if (set === 2) {
      return i + 1 < n && isDigit(codes[i]) && isDigit(codes[i + 1])
        ? [1 + cost(i + 2, 2), 'C']
        : [INF];
    }
    let best: [number, Step?] = inSet(set, code(i)) ? [1 + cost(i + 1, set), 'char'] : [INF];
    const other: CodeSet = set === 0 ? 1 : 0; // SHIFT: one character from the other of A and B
    if (inSet(other, code(i)) && 2 + cost(i + 1, set) < best[0]) {
      best = [2 + cost(i + 1, set), 'shift'];
    }
    return best;
  };
  for (let i = n - 1; i >= 0; i--) {
    const st = SETS.map((set) => stay(i, set));
    for (const set of SETS) {
      const here = st[set] ?? [INF];
      let best: [number, Step | undefined, CodeSet] = [here[0], here[1], set];
      for (const t of SETS) {
        const there = st[t] ?? [INF];
        if (t !== set && 1 + there[0] < best[0]) best = [1 + there[0], there[1], t];
      }
      (f[i] as number[])[set] = best[0];
      (how[i] as [number, Step | undefined, CodeSet][])[set] = best;
    }
  }
  let start: CodeSet = 0;
  for (const set of [1, 2] as const) if (cost(0, set) < cost(0, start)) start = set;
  if (cost(0, start) >= INF) return null;
  const values: number[] = [START[start]];
  let cur: CodeSet = start;
  let i = 0;
  while (i < n) {
    const h = how[i]?.[cur];
    if (!h) return null;
    if (h[2] !== cur) {
      values.push(CODE_TO[h[2]]);
      cur = h[2];
    }
    if (h[1] === 'fnc1') {
      values.push(102);
      i++;
    } else if (h[1] === 'C') {
      values.push((code(i) - 48) * 10 + code(i + 1) - 48);
      i += 2;
    } else if (h[1] === 'shift') {
      values.push(SHIFT, valueIn(cur === 0 ? 1 : 0, code(i)));
      i++;
    } else {
      values.push(valueIn(cur, code(i)));
      i++;
    }
  }
  let sum = values[0] ?? 0;
  for (let k = 1; k < values.length; k++) sum += (values[k] ?? 0) * k;
  values.push(sum % 103, 106);
  return values;
}

/** Modules for a list of symbol values. */
export function code128Bits(values: readonly number[]): string {
  const widths: number[] = [];
  for (const v of values) for (const d of C128[v] ?? '') widths.push(Number(d));
  return widthsToBits(widths);
}

export function code128(input: string): Encoding {
  if (!input) return { error: 'Type the text to encode.' };
  // Whole code points, so an emoji is quoted intact.
  for (const ch of Array.from(input)) {
    if ((ch.codePointAt(0) ?? 0) > 127) {
      return {
        error:
          'Code 128 holds only basic ASCII characters (no accents, symbols such as € or emoji). "' +
          ch +
          '" can’t be encoded.',
      };
    }
  }
  const values = code128Values(input);
  if (!values) return { error: 'Type the text to encode.' };
  return {
    bits: code128Bits(values),
    value: input,
    symbols: values.length,
    notes: [],
    // eslint-disable-next-line no-control-regex
    text: { kind: 'center', s: input.replace(/[\x00-\x1f\x7f]/g, ' ') },
  };
}
