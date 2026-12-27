// Reading the Image Toolkit's test images in this folder (written by make-fixtures.ts).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = import.meta.dirname;

export function fixture(name: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(readFileSync(join(dir, name)));
}

/** The colors of the six blocks in blocks.png, left to right and top to bottom. */
export const blockColors: readonly (readonly [number, number, number])[] = [
  [200, 60, 40],
  [60, 160, 80],
  [50, 90, 200],
  [128, 128, 128],
  [240, 170, 30],
  [40, 190, 200],
];

export function ascii(bytes: Uint8Array): string {
  return String.fromCharCode(...bytes);
}

export function includes(bytes: Uint8Array, text: string): boolean {
  return Buffer.from(bytes).includes(Buffer.from(text, 'latin1'));
}
