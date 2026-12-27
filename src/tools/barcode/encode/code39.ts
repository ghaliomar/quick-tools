// Code 39, with an optional mod 43 check character.

import { info, type Encoding, type Message } from '../types.ts';
import { widthsToBits } from './check.ts';

/** The characters Code 39 holds, in check character order. */
export const C39_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%';

/** Nine elements per character (bar, space, ...), 1 for wide. */
export const C39: Readonly<Record<string, string>> = {
  '0': '000110100',
  '1': '100100001',
  '2': '001100001',
  '3': '101100000',
  '4': '000110001',
  '5': '100110000',
  '6': '001110000',
  '7': '000100101',
  '8': '100100100',
  '9': '001100100',
  A: '100001001',
  B: '001001001',
  C: '101001000',
  D: '000011001',
  E: '100011000',
  F: '001011000',
  G: '000001101',
  H: '100001100',
  I: '001001100',
  J: '000011100',
  K: '100000011',
  L: '001000011',
  M: '101000010',
  N: '000010011',
  O: '100010010',
  P: '001010010',
  Q: '000000111',
  R: '100000110',
  S: '001000110',
  T: '000010110',
  U: '110000001',
  V: '011000001',
  W: '111000000',
  X: '010010001',
  Y: '110010000',
  Z: '011010000',
  '-': '010000101',
  '.': '110000100',
  ' ': '011000100',
  '*': '010010100',
  $: '010101000',
  '/': '010100010',
  '+': '010001010',
  '%': '000101010',
};

/** Wide to narrow ratio for Code 39 and ITF-14 (both allow 2:1 to 3:1). */
export const WIDE = 3;

/** The mod 43 check character for a value of Code 39 characters. */
export function code39Check(s: string): string {
  let sum = 0;
  for (const ch of s) sum += C39_CHARS.indexOf(ch);
  return C39_CHARS[sum % 43] ?? '';
}

export function code39(input: string, options: { c39check?: boolean } = {}): Encoding {
  if (!input) return { error: 'Type the text to encode.' };
  // Only a to z is capitalized: toUpperCase() would also turn ß into SS and change the text.
  const s = input.replace(/[a-z]/g, (c) => c.toUpperCase());
  const notes: Message[] = [];
  if (s !== input) notes.push(info('Converted to capitals: Code 39 has no lowercase letters.'));
  for (const ch of Array.from(s)) {
    if (ch === '*' || !C39_CHARS.includes(ch)) {
      return {
        error:
          'Code 39 can hold capital letters A to Z, digits, space and - . $ / + %. "' +
          ch +
          '" can’t be encoded.',
      };
    }
  }
  const full = options.c39check ? s + code39Check(s) : s;
  const widths: number[] = [];
  Array.from('*' + full + '*').forEach((ch, k) => {
    if (k) widths.push(1); // narrow gap between characters
    for (const b of C39[ch] ?? '') widths.push(b === '1' ? WIDE : 1);
  });
  // The widths alternate bar and space; the gaps keep the alternation because
  // each character has nine elements.
  return { bits: widthsToBits(widths), value: full, notes, text: { kind: 'center', s: full } };
}
