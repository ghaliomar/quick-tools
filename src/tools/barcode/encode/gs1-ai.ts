// GS1 application identifiers: the data each known AI takes, and AI lengths.

/**
 * One part of an AI's data: digits (N) or the GS1 character set 82 (X), with
 * its length range and checks.
 */
export interface AiPart {
  t: 'N' | 'X';
  min: number;
  max: number;
  /** The last digit is a GS1 check digit. */
  check?: boolean;
  /** A date: YYMMDD (d), YYMMDDHHMM (dt) or YYMMDDHH (dh). */
  date?: 'd' | 'dt' | 'dh';
  /** Must be the digit 0. */
  zero?: boolean;
  /** Nothing, MM or MMSS. */
  mmss?: boolean;
}

export interface AiSpec {
  title: string;
  parts: AiPart[];
}

type Extra = Pick<AiPart, 'check' | 'date' | 'zero' | 'mmss'>;
const N = (min: number, max: number, extra: Extra = {}): AiPart => ({ t: 'N', min, max, ...extra });
const X = (min: number, max: number): AiPart => ({ t: 'X', min, max });

function buildTable(): Record<string, AiSpec> {
  const table: Record<string, AiSpec> = {};
  const def = (code: string, title: string, parts: AiPart[]) => {
    table[code] = { title, parts };
  };
  def('00', 'SSCC', [N(18, 18, { check: true })]);
  def('01', 'GTIN', [N(14, 14, { check: true })]);
  def('02', 'CONTENT', [N(14, 14, { check: true })]);
  def('03', 'MTO GTIN', [N(14, 14, { check: true })]);
  def('10', 'BATCH/LOT', [X(1, 20)]);
  for (const [code, title] of [
    ['11', 'PROD DATE'],
    ['12', 'DUE DATE'],
    ['13', 'PACK DATE'],
    ['15', 'BEST BEFORE'],
    ['16', 'SELL BY'],
    ['17', 'USE BY'],
  ] as const) {
    def(code, title, [N(6, 6, { date: 'd' })]);
  }
  def('20', 'VARIANT', [N(2, 2)]);
  def('21', 'SERIAL', [X(1, 20)]);
  def('22', 'CPV', [X(1, 20)]);
  def('30', 'VAR. COUNT', [N(1, 8)]);
  def('37', 'COUNT', [N(1, 8)]);
  def('240', 'ADDITIONAL ID', [X(1, 30)]);
  def('241', 'CUST. PART No.', [X(1, 30)]);
  def('250', 'SECONDARY SERIAL', [X(1, 30)]);
  def('251', 'REF. TO SOURCE', [X(1, 30)]);
  def('253', 'GDTI', [N(13, 13, { check: true }), X(0, 17)]);
  def('254', 'GLN EXTENSION COMPONENT', [X(1, 20)]);
  def('400', 'ORDER NUMBER', [X(1, 30)]);
  def('401', 'GINC', [X(1, 30)]);
  def('402', 'GSIN', [N(17, 17, { check: true })]);
  def('403', 'ROUTE', [X(1, 30)]);
  [
    'SHIP TO LOC',
    'BILL TO',
    'PURCHASE FROM',
    'SHIP FOR LOC',
    'LOC No.',
    'PAY TO',
    'PROD/SERV LOC',
  ].forEach((title, i) => def(String(410 + i), title, [N(13, 13, { check: true })]));
  def('420', 'SHIP TO POST', [X(1, 20)]);
  def('421', 'SHIP TO POST', [N(3, 3), X(1, 9)]);
  // Measures: 0 to 5 decimals in the last digit, six digits of data.
  for (const [code, title] of Object.entries(MEASURES)) {
    for (let n = 0; n <= 5; n++) {
      def(code + n, title + (n ? ', ' + n + ' decimals' : ''), [N(6, 6)]);
    }
  }
  // Amounts: 0 to 9 decimals.
  for (let dec = 0; dec <= 9; dec++) {
    def('390' + dec, 'AMOUNT', [N(1, 15)]);
    def('391' + dec, 'AMOUNT (with ISO currency)', [N(3, 3), N(1, 15)]);
    def('392' + dec, 'PRICE', [N(1, 15)]);
    def('393' + dec, 'PRICE (with ISO currency)', [N(3, 3), N(1, 15)]);
  }
  def('7003', 'EXPIRY TIME', [N(10, 10, { date: 'dt' })]);
  def('8003', 'GRAI', [N(1, 1, { zero: true }), N(13, 13, { check: true }), X(0, 16)]);
  def('8004', 'GIAI', [X(1, 30)]);
  // GTIN, piece number, total pieces.
  def('8006', 'ITIP', [N(14, 14, { check: true }), N(2, 2), N(2, 2)]);
  def('8026', 'ITIP CONTENT', [N(14, 14, { check: true }), N(2, 2), N(2, 2)]);
  // YYMMDDHH, then nothing, MM or MMSS.
  def('8008', 'PROD TIME', [N(8, 8, { date: 'dh' }), N(0, 4, { mmss: true })]);
  def('8020', 'REF No.', [X(1, 25)]);
  def('90', 'INTERNAL', [X(1, 30)]);
  for (let internal = 91; internal <= 99; internal++) def(String(internal), 'INTERNAL', [X(1, 90)]);
  return table;
}

/** The measure AIs (first three digits) and what they measure. */
const MEASURES: Readonly<Record<string, string>> = {
  310: 'NET WEIGHT (kg)',
  311: 'LENGTH (m)',
  312: 'WIDTH (m)',
  313: 'HEIGHT (m)',
  314: 'AREA (m²)',
  315: 'NET VOLUME (l)',
  316: 'NET VOLUME (m³)',
  320: 'NET WEIGHT (lb)',
  321: 'LENGTH (in)',
  322: 'LENGTH (ft)',
  323: 'LENGTH (yd)',
  324: 'WIDTH (in)',
  325: 'WIDTH (ft)',
  326: 'WIDTH (yd)',
  327: 'HEIGHT (in)',
  328: 'HEIGHT (ft)',
  329: 'HEIGHT (yd)',
  330: 'GROSS WEIGHT (kg)',
  331: 'LENGTH (m), log',
  332: 'WIDTH (m), log',
  333: 'HEIGHT (m), log',
  334: 'AREA (m²), log',
  335: 'VOLUME (l), log',
  336: 'VOLUME (m³), log',
  337: 'KG PER m²',
  340: 'GROSS WEIGHT (lb)',
  341: 'LENGTH (in), log',
  342: 'LENGTH (ft), log',
  343: 'LENGTH (yd), log',
  344: 'WIDTH (in), log',
  345: 'WIDTH (ft), log',
  346: 'WIDTH (yd), log',
  347: 'HEIGHT (in), log',
  348: 'HEIGHT (ft), log',
  349: 'HEIGHT (yd), log',
  350: 'AREA (in²)',
  351: 'AREA (ft²)',
  352: 'AREA (yd²)',
  353: 'AREA (in²), log',
  354: 'AREA (ft²), log',
  355: 'AREA (yd²), log',
  356: 'NET WEIGHT (troy oz)',
  357: 'NET VOLUME (oz)',
  360: 'NET VOLUME (qt)',
  361: 'NET VOLUME (gal.)',
  362: 'VOLUME (qt), log',
  363: 'VOLUME (gal.), log',
  364: 'VOLUME (in³)',
  365: 'VOLUME (ft³)',
  366: 'VOLUME (yd³)',
  367: 'VOLUME (in³), log',
  368: 'VOLUME (ft³), log',
  369: 'VOLUME (yd³), log',
};

/** Every AI the page knows, with its data. */
export const GS1_AI: Readonly<Record<string, AiSpec>> = buildTable();

/**
 * Element strings whose AI starts with these two digits have a predefined
 * total length (AI included), so no FNC1 separator follows them (GS1 General
 * Specifications 7.8.5).
 */
export const GS1_PREDEFINED: Readonly<Record<string, number>> = {
  '00': 20,
  '01': 16,
  '02': 16,
  '03': 16,
  '04': 18,
  '11': 8,
  '12': 8,
  '13': 8,
  '14': 8,
  '15': 8,
  '16': 8,
  '17': 8,
  '18': 8,
  '19': 8,
  '20': 4,
  '31': 10,
  '32': 10,
  '33': 10,
  '34': 10,
  '35': 10,
  '36': 10,
  '41': 16,
};

/** Number of digits in an AI, by its first two digits. No AIs start with other prefixes. */
export const GS1_AI_LENGTH: Readonly<Record<string, number>> = (() => {
  const lengths: Record<string, number> = {};
  for (const k of '00 01 02 03 04 10 11 12 13 15 16 17 20 21 22 30 37 90 91 92 93 94 95 96 97 98 99'.split(
    ' ',
  )) {
    lengths[k] = 2;
  }
  for (const k of '23 24 25 40 41 42 71'.split(' ')) lengths[k] = 3;
  for (const k of '31 32 33 34 35 36 39 43 70 72 80 81 82'.split(' ')) lengths[k] = 4;
  return lengths;
})();

/** GS1 AI encodable character set 82. */
export const GS1_CHARSET = /^[!"%&'()*+,\-./0-9:;<=>?A-Z_a-z]*$/;

export function hasOwn(table: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(table, key);
}

/** The spec for a known AI, or undefined. */
export function aiSpec(ai: string): AiSpec | undefined {
  return hasOwn(GS1_AI, ai) ? GS1_AI[ai] : undefined;
}
