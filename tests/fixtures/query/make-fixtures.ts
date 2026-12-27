import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { openDuckDB } from './duckdb.ts';

// Writes the input files for the Data Query tests to tests/fixtures/query/. The output is the
// same on every run.
//
//   npm run fixtures:query
//
// people.csv     quoted fields with commas, quotes and a line break, UTF-8 text, an empty cell
// orders.tsv     tab-separated orders for a join with people.csv
// items.json     a JSON array of objects
// events.ndjson  JSON Lines
// sales.parquet  written by DuckDB-Wasm's own COPY ... TO
// book.xlsx      two sheets: People (text, dates, integers, an empty cell) and Totals (decimals,
//                booleans); stored without compression

const here = import.meta.dirname;
const write = (name: string, data: string | Uint8Array) => writeFileSync(join(here, name), data);

write(
  'people.csv',
  [
    'id,name,city,joined,score',
    '1,"Ada, Countess",London,2024-01-15,91.5',
    '2,"Zoë ""Z"" Ölund",Malmö,2023-11-02,88',
    '3,"Line',
    'Break",東京,2024-03-30,',
    '4,Bob,Paris,2022-07-01,72.25',
    '',
  ].join('\n'),
);

write(
  'orders.tsv',
  [
    'order_id\tperson_id\tamount',
    '100\t1\t12.5',
    '101\t1\t7.25',
    '102\t2\t30',
    '103\t4\t5',
    '',
  ].join('\n'),
);

// Formatted as Prettier formats JSON, so that the lint check passes on the file.
write(
  'items.json',
  `${JSON.stringify(
    [
      { sku: 'A-1', title: 'Pencil', price: 0.5, tags: ['office', 'wood'] },
      { sku: 'B-2', title: 'Notebook', price: 3.25, tags: ['office'] },
      { sku: 'C-3', title: 'Lamp', price: 19.99, tags: [] },
    ],
    null,
    2,
  ).replace(
    /\[\n\s+("[^"\n]*"(?:,\n\s+"[^"\n]*")*)\n\s+\]/g,
    (_all, items: string) => `[${items.replace(/,\n\s+/g, ', ')}]`,
  )}\n`,
);

write(
  'events.ndjson',
  [
    { person_id: 1, event: 'login', at: '2024-05-01T10:00:00' },
    { person_id: 2, event: 'login', at: '2024-05-01T11:30:00' },
    { person_id: 1, event: 'logout', at: '2024-05-01T12:15:00' },
    { person_id: 4, event: 'login', at: '2024-05-02T09:05:00' },
    { person_id: 3, event: 'login', at: '2024-05-03T08:00:00' },
  ]
    .map((e) => JSON.stringify(e))
    .join('\n') + '\n',
);

// sales.parquet, written by DuckDB-Wasm. In Node it writes to the real file system.
{
  const { conn } = await openDuckDB();
  conn.query(`COPY (
    SELECT * FROM (VALUES
      (1, 'north', 120.50::DECIMAL(10,2), DATE '2024-01-01'),
      (2, 'south', 80.00::DECIMAL(10,2), DATE '2024-01-02'),
      (1, 'north', 45.25::DECIMAL(10,2), DATE '2024-01-03'),
      (4, 'west', 300.10::DECIMAL(10,2), DATE '2024-01-03')
    ) t(person_id, region, amount, day)
  ) TO '${join(here, 'sales.parquet').replaceAll("'", "''")}' (FORMAT parquet)`);
  // In Node, DuckDB writes to a temporary file first and leaves a copy of it behind.
  rmSync(join(here, 'tmp_sales.parquet'), { force: true });
}

// book.xlsx: a minimal workbook with shared strings and a date style.
{
  const xml = (body: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${body}`;
  const strings: string[] = [];
  const s = (text: string) => {
    let i = strings.indexOf(text);
    if (i < 0) i = strings.push(text) - 1;
    return i;
  };
  const col = (c: number) => String.fromCharCode(65 + c);
  type V = string | number | boolean | { date: number } | null;
  const sheet = (rows: V[][]) =>
    xml(
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows
        .map(
          (row, r) =>
            `<row r="${r + 1}">${row
              .map((v, c) => {
                const ref = `${col(c)}${r + 1}`;
                if (v === null) return '';
                if (typeof v === 'string') return `<c r="${ref}" t="s"><v>${s(v)}</v></c>`;
                if (typeof v === 'boolean') return `<c r="${ref}" t="b"><v>${v ? 1 : 0}</v></c>`;
                if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
                return `<c r="${ref}" s="1"><v>${v.date}</v></c>`;
              })
              .join('')}</row>`,
        )
        .join('')}</sheetData></worksheet>`,
    );
  // Excel day numbers: 45306 is 2024-01-15, 45232 is 2023-11-02.
  const people = sheet([
    ['name', 'born', 'visits'],
    ['Ada', { date: 45306 }, 3],
    ['Zoë', { date: 45232 }, null],
    ['Bob', null, 12],
  ]);
  const totals = sheet([
    ['region', 'total', 'closed'],
    ['north', 165.75, true],
    ['south', 80, false],
  ]);
  const escape = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const files: [string, string][] = [
    [
      '[Content_Types].xml',
      xml(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
          '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
          '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
          '</Types>',
      ),
    ],
    [
      '_rels/.rels',
      xml(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
          '</Relationships>',
      ),
    ],
    [
      'xl/workbook.xml',
      xml(
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
          '<sheets><sheet name="People" sheetId="1" r:id="rId1"/><sheet name="Totals" sheetId="2" r:id="rId2"/></sheets>' +
          '</workbook>',
      ),
    ],
    [
      'xl/_rels/workbook.xml.rels',
      xml(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
          '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>' +
          '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
          '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>' +
          '</Relationships>',
      ),
    ],
    [
      'xl/styles.xml',
      xml(
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
          '<fonts count="1"><font/></fonts><fills count="1"><fill/></fills><borders count="1"><border/></borders>' +
          '<cellStyleXfs count="1"><xf/></cellStyleXfs>' +
          '<cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs>' +
          '</styleSheet>',
      ),
    ],
    ['xl/worksheets/sheet1.xml', people],
    ['xl/worksheets/sheet2.xml', totals],
  ];
  files.push([
    'xl/sharedStrings.xml',
    xml(
      `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${strings
        .map((t) => `<si><t>${escape(t)}</t></si>`)
        .join('')}</sst>`,
    ),
  ]);
  write('book.xlsx', storedZip(files.map(([name, text]) => [name, Buffer.from(text, 'utf8')])));
}

/** A ZIP archive with stored (uncompressed) entries and a fixed date. */
function storedZip(entries: [string, Buffer][]): Uint8Array {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  const time = 0; // 00:00:00
  const date = ((2024 - 1980) << 9) | (1 << 5) | 1; // 2024-01-01
  for (const [name, data] of entries) {
    const nameBytes = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(20, 6);
    head.writeUInt16LE(0x0800, 8);
    head.writeUInt16LE(0, 10);
    head.writeUInt16LE(time, 12);
    head.writeUInt16LE(date, 14);
    head.writeUInt32LE(crc, 16);
    head.writeUInt32LE(data.length, 20);
    head.writeUInt32LE(data.length, 24);
    head.writeUInt16LE(nameBytes.length, 28);
    head.writeUInt32LE(offset, 42);
    parts.push(local, nameBytes, data);
    central.push(head, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const centralSize = central.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, ...central, end]));
}
