// QR Code Generator: the inputs recorded in tests/golden/qr/, and how the matrix is read.

export type QrTab = 'text' | 'wifi' | 'contact' | 'email' | 'phone' | 'sms';
export type QrEcc = 'L' | 'M' | 'Q' | 'H';

export interface QrCase {
  id: string;
  tab: QrTab;
  /** Form fields by element id: strings for text inputs and selects, booleans for checkboxes. */
  fields: Record<string, string | boolean>;
}

export const qrEccLevels: readonly QrEcc[] = ['L', 'M', 'Q', 'H'];

/** About 1,500 characters of plain ASCII: too much for level H, which holds at most 1,273 bytes. */
const longText = Array.from(
  { length: 30 },
  (_, i) => `Line ${String(i + 1).padStart(2, '0')}: the quick brown fox jumps over the lazy dog.`,
).join('\n');

export const qrCases: readonly QrCase[] = [
  { id: 'url', tab: 'text', fields: { text: 'https://ghaliomar.com/quick-tools/qr/' } },
  { id: 'numeric', tab: 'text', fields: { text: '00123456789012345678' } },
  { id: 'alphanumeric', tab: 'text', fields: { text: 'HELLO WORLD $25.00 +/-' } },
  { id: 'unicode', tab: 'text', fields: { text: 'Grüße aus Zürich, 東京 🌸 ½ «ok»' } },
  {
    id: 'wifi',
    tab: 'wifi',
    fields: { ssid: 'Café;Net "5G"', security: 'WPA', wifipw: 'p@ss:w,rd\\1', hidden: true },
  },
  { id: 'wifi-open', tab: 'wifi', fields: { ssid: 'Guest', security: 'nopass' } },
  {
    id: 'vcard',
    tab: 'contact',
    fields: {
      first: 'Ana',
      last: 'Lima, Jr.',
      cphone: '+1 555 0100',
      cemail: 'ana@example.com',
      org: 'Example; Co',
      jobtitle: 'Engineer',
      website: 'https://example.com',
    },
  },
  {
    id: 'email',
    tab: 'email',
    fields: {
      mailto: 'someone@example.com',
      subject: 'Hello & welcome',
      body: 'Line one\nLine two?',
    },
  },
  { id: 'phone', tab: 'phone', fields: { tel: '+1 (555) 123-4567' } },
  { id: 'sms', tab: 'sms', fields: { smsto: '+1 555 123 4567', smsbody: 'On my way: 10 min' } },
  { id: 'long', tab: 'text', fields: { text: longText } },
];

/**
 * The module matrix drawn by an SVG from the page: one string of 0 (light) and 1 (dark) per
 * row, quiet zone removed. The page draws each horizontal run of dark modules as
 * `M{x},{y}h{n}v1h-{n}z` in a viewBox that includes `border` modules of quiet zone.
 */
export function qrMatrixFromSvg(svg: string, border: number): string[] {
  const view = /viewBox="0 0 (\d+) (\d+)"/.exec(svg);
  if (!view) throw new Error('no viewBox in the SVG');
  const n = Number(view[1]);
  const grid = Array.from({ length: n }, () => Array<string>(n).fill('0'));
  const d = /<path d="([^"]*)"/.exec(svg)?.[1] ?? '';
  for (const run of d.matchAll(/M(\d+),(\d+)h(\d+)v1h-\d+z/g)) {
    const [x, y, len] = [Number(run[1]), Number(run[2]), Number(run[3])];
    const row = grid[y];
    for (let i = 0; row && i < len; i++) row[x + i] = '1';
  }
  return grid.slice(border, n - border).map((row) => row.slice(border, n - border).join(''));
}

/** A file in tests/golden/qr/. */
export interface QrRecord {
  id: string;
  tab: QrTab;
  fields: Record<string, string | boolean>;
  payload: string;
  levels: Record<
    QrEcc,
    {
      info: string | null;
      messages: string[];
      version: number | null;
      eccUsed: QrEcc | null;
      matrix: string[] | null;
    }
  >;
}

/**
 * What a port must reproduce from a QR record: the payload, and per requested level the version,
 * the level used and the matrix (null when the input does not fit). The info line and messages
 * are page text and may change.
 */
export function qrFacts(r: Pick<QrRecord, 'payload' | 'levels'>) {
  return {
    payload: r.payload,
    levels: Object.fromEntries(
      qrEccLevels.map((ecc) => {
        const { version, eccUsed, matrix } = r.levels[ecc];
        return [ecc, { version, eccUsed, matrix }];
      }),
    ),
  };
}
