// Text shown for each format: the field hint and the example value.

import type { Format } from './types.ts';

export const HINTS: Readonly<Record<Format, string>> = {
  code128:
    'Letters, digits and symbols (basic ASCII). Used for shipping labels, inventory and asset tags. The shortest encoding is picked automatically.',
  ean13:
    '12 digits (the check digit is added) or all 13. Retail products worldwide. An ISBN-10 or ISBN-13 for a book works too.',
  ean8: '7 digits (the check digit is added) or all 8. Small retail packages.',
  upca: '11 digits (the check digit is added) or all 12. Retail products in the US and Canada.',
  upce: '6 digits, 7 starting with the number system (0 or 1), or all 8 with the check digit. A 12-digit UPC-A with enough zeros is shortened automatically. Small packages in the US and Canada.',
  gs1128:
    'Each application identifier in brackets followed by its data, such as (01) GTIN, (17) use-by date YYMMDD, (10) batch, (00) SSCC or (21) serial. Shipping and logistics labels; every value is checked against its AI.',
  code39:
    'Capital letters, digits, space and - . $ / + %. Older industrial, library and ID-badge systems.',
  itf14: '13 digits (the check digit is added) or all 14. Outer shipping cartons (GTIN-14).',
};

/** The value a format starts with, also shown as the placeholder. */
export const EXAMPLES: Readonly<Record<Format, string>> = {
  code128: 'ABC-12345',
  gs1128: '(01)09501101530003(17)261231(10)ABC123',
  ean13: '590123412345',
  ean8: '9638507',
  upca: '03600029145',
  upce: '0425261',
  code39: 'CODE 39',
  itf14: '1540014128876',
};

export const ADDON_HINT =
  'A small second barcode on the right: 2 digits for a magazine or newspaper issue, 5 for a book’s price (first digit 5 = US dollars, so 51995 is $19.95; 90000 = no suggested price).';
