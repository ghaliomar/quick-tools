// Digit patterns and guard bars shared by EAN-13, EAN-8, UPC-A, UPC-E and the add-ons.

/** Left-hand odd parity (L) patterns for digits 0 to 9. */
export const EAN_L = [
  '0001101',
  '0011001',
  '0010011',
  '0111101',
  '0100011',
  '0110001',
  '0101111',
  '0111011',
  '0110111',
  '0001011',
] as const;
/** Right-hand (R) patterns: L with bars and spaces swapped. */
export const EAN_R = EAN_L.map((p) => p.replace(/./g, (b) => (b === '0' ? '1' : '0')));
/** Left-hand even parity (G) patterns: R reversed. */
export const EAN_G = EAN_R.map((p) => p.split('').reverse().join(''));

/** The pattern for a digit in a set. */
export function digitBits(set: 'L' | 'G' | 'R', digit: string): string {
  const table = set === 'L' ? EAN_L : set === 'G' ? EAN_G : EAN_R;
  return table[Number(digit)] ?? '';
}

/**
 * Guards, a left half with the given parity (L or G per digit, L when not
 * given), the centre guard and a right half in R.
 */
export function eanBits(digits: string, parity?: string): string {
  const half = digits.length / 2;
  let bits = '101';
  for (let i = 0; i < half; i++)
    bits += digitBits(parity?.[i] === 'G' ? 'G' : 'L', digits[i] ?? '');
  bits += '01010';
  for (let i = half; i < digits.length; i++) bits += digitBits('R', digits[i] ?? '');
  return bits + '101';
}

/**
 * Modules whose bars run long: the guard patterns, and for UPC-A also the
 * first and last digit.
 */
export function eanTall(len: number, half: number, upc = false): boolean[] {
  const tall: boolean[] = [];
  for (let m = 0; m < len; m++) {
    let guard = m < 3 || (m >= 3 + 7 * half && m < 8 + 7 * half) || m >= len - 3;
    if (upc && (m < 10 || m >= len - 10)) guard = true;
    tall.push(guard);
  }
  return tall;
}
