// One entry point for every format.

import { takesAddon } from '../formats.ts';
import type { Encoding, Format } from '../types.ts';
import { withAddon } from './addon.ts';
import { code128 } from './code128.ts';
import { code39 } from './code39.ts';
import { ean13 } from './ean13.ts';
import { ean8 } from './ean8.ts';
import { gs1128 } from './gs1128.ts';
import { itf14 } from './itf14.ts';
import { upca } from './upca.ts';
import { upce } from './upce.ts';

export interface EncodeOptions {
  /** Code 39: add the mod 43 check character. */
  c39check?: boolean;
  /** EAN-13, UPC-A and UPC-E: a 2- or 5-digit add-on, or empty. */
  addon?: string;
  /** GS1-128: the year two-digit years in dates are read against. Defaults to this year. */
  year?: number;
}

/** Encodes a value as typed (Code 128 keeps surrounding spaces; trim others first). */
export function encode(format: Format, input: string, options: EncodeOptions = {}): Encoding {
  let enc: Encoding;
  switch (format) {
    case 'code128':
      enc = code128(input);
      break;
    case 'gs1128':
      enc = gs1128(input, options);
      break;
    case 'ean13':
      enc = ean13(input);
      break;
    case 'ean8':
      enc = ean8(input);
      break;
    case 'upca':
      enc = upca(input);
      break;
    case 'upce':
      enc = upce(input);
      break;
    case 'code39':
      enc = code39(input, options);
      break;
    case 'itf14':
      enc = itf14(input);
      break;
  }
  return takesAddon(format) ? withAddon(enc, options.addon ?? '') : enc;
}
