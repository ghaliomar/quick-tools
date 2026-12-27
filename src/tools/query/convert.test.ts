import { TomlDate } from 'smol-toml';
import { describe, expect, it } from 'vitest';
import {
  convertData,
  ConvertError,
  detectFormat,
  parseData,
  writeData,
  type DataFormat,
} from './convert';

const sample = {
  title: 'Example',
  owner: { name: 'Tom', tags: ['a', 'b'] },
  servers: [
    { name: 'alpha', ip: '10.0.0.1', port: 8001, enabled: true },
    { name: 'beta', ip: '10.0.0.2', port: 8002, enabled: false },
  ],
  ratio: 0.25,
  empty: {},
};

/** Plain values for comparing: dates as their text. */
const plain = (v: unknown) =>
  JSON.parse(JSON.stringify(v, (_k, x: unknown) => (typeof x === 'bigint' ? String(x) : x)));

describe('round trips', () => {
  const formats: DataFormat[] = ['json', 'yaml', 'toml'];
  for (const a of formats) {
    for (const b of formats) {
      it(`${a} to ${b} and back keeps the data`, () => {
        const start = writeData(sample, a);
        const there = convertData(start, a, b);
        expect(there.notes).toEqual([]);
        const back = convertData(there.text, b, a);
        expect(parseData(back.text, a).value).toEqual(sample);
      });
    }
  }

  it('JSON to YAML to TOML to JSON', () => {
    const yaml = convertData(JSON.stringify(sample), 'auto', 'yaml');
    const toml = convertData(yaml.text, 'auto', 'toml');
    const json = convertData(toml.text, 'auto', 'json');
    expect([yaml.from, toml.from, json.from]).toEqual(['json', 'yaml', 'toml']);
    expect(JSON.parse(json.text)).toEqual(sample);
  });
});

describe('detectFormat', () => {
  it('tries JSON, then TOML, then YAML', () => {
    expect(detectFormat('{"a": 1}')).toBe('json');
    expect(detectFormat('[1, 2]')).toBe('json');
    expect(detectFormat('[server]\nport = 8080\n')).toBe('toml');
    expect(detectFormat('a = 1')).toBe('toml');
    expect(detectFormat('a: 1\nb: [x, y]\n')).toBe('yaml');
    expect(detectFormat('[a, b]')).toBe('yaml');
  });
});

describe('TOML limits', () => {
  it('leaves out null keys with a note', () => {
    const r = convertData('{"a": 1, "b": null, "c": {"d": null, "e": 2}}', 'json', 'toml');
    expect(r.text).toBe('a = 1\n\n[c]\ne = 2\n');
    expect(r.notes).toEqual(['TOML has no null, so these keys were left out: b, c.d.']);
  });

  it('refuses a null in a list', () => {
    expect(() => convertData('{"list": [1, null]}', 'json', 'toml')).toThrow(
      new ConvertError('TOML has no null, and the list list holds one at position 2.'),
    );
  });

  it('refuses anything but a table at the top', () => {
    expect(() => convertData('[1, 2]', 'json', 'toml')).toThrow(/needs a table.*a list/);
    expect(() => convertData('42', 'json', 'toml')).toThrow(/a single value/);
    expect(() => convertData('null', 'json', 'toml')).toThrow(/null/);
  });
});

describe('dates', () => {
  it('keeps TOML dates as YAML dates and back', () => {
    const toml =
      'day = 2024-01-02\nlocal = 2024-01-02T03:04:05\nzoned = 1979-05-27T07:32:00-08:00\ntime = 07:32:00\n';
    const yaml = convertData(toml, 'toml', 'yaml');
    expect(yaml.text).toBe(
      'day: 2024-01-02\nlocal: 2024-01-02T03:04:05\nzoned: 1979-05-27T07:32:00-08:00\ntime: 07:32:00\n',
    );
    expect(yaml.notes).toEqual([
      'YAML has no time of day without a date, so times were written as text.',
    ]);
    const back = convertData(yaml.text, 'yaml', 'toml');
    expect(back.text).toBe(
      'day = 2024-01-02\nlocal = 2024-01-02T03:04:05\nzoned = 1979-05-27T07:32:00-08:00\ntime = "07:32:00"\n',
    );
  });

  it('reads YAML timestamps with spaces and short offsets', () => {
    const v = parseData('a: 2001-12-14 21:59:43.10 -5\nb: 2002-12-14\n', 'yaml').value as Record<
      string,
      TomlDate
    >;
    expect(v.a).toBeInstanceOf(TomlDate);
    expect(v.a?.toISOString()).toBe('2001-12-14T21:59:43.100-05:00');
    expect(v.b?.isDate() && !v.b.isTime()).toBe(true);
  });

  it('writes dates as text in JSON, with a note', () => {
    const r = convertData('when = 2024-01-02\n', 'toml', 'json');
    expect(JSON.parse(r.text)).toEqual({ when: '2024-01-02' });
    expect(r.notes).toEqual(['JSON has no dates, so dates were written as text.']);
  });
});

describe('notes and errors', () => {
  it('says YAML comments and anchors are not kept', () => {
    const r = convertData('# top\nbase: &b {x: 1}\nuse: *b # alias\n', 'yaml', 'json');
    expect(JSON.parse(r.text)).toEqual({ base: { x: 1 }, use: { x: 1 } });
    expect(r.notes).toEqual([
      'YAML comments are not kept.',
      'YAML anchors and aliases are written out in full.',
    ]);
  });

  it('reads several YAML documents as a list', () => {
    const r = convertData('a: 1\n---\na: 2\n', 'yaml', 'json');
    expect(JSON.parse(r.text)).toEqual([{ a: 1 }, { a: 2 }]);
    expect(r.notes).toEqual(['The input holds 2 YAML documents, read as a list.']);
  });

  it('keeps large integers exact', () => {
    const r = convertData('{"id": 12345678901234567890}', 'json', 'toml');
    expect(r.text).toBe('id = 12345678901234567890\n');
    expect(plain(parseData(r.text, 'toml').value)).toEqual({ id: '12345678901234567890' });
    expect(convertData(r.text, 'toml', 'json').text).toBe('{\n  "id": 12345678901234567890\n}\n');
  });

  it('writes NaN and infinity as null in JSON, with a note', () => {
    const r = convertData('a = nan\nb = inf\n', 'toml', 'json');
    expect(JSON.parse(r.text)).toEqual({ a: null, b: null });
    expect(r.notes).toEqual(['JSON has no NaN or infinity, so they were written as null.']);
  });

  it('reports where the input is wrong', () => {
    expect(() => parseData('{"a": 1,\n "b": }', 'json')).toThrow(
      /^Not valid JSON(?: \(line 2, column 7\))?: Unexpected token .}.$/,
    );
    expect(() => parseData('a = \n', 'toml')).toThrow(/^Not valid TOML \(line 1, column/);
    expect(() => parseData('a: [1, 2\n', 'yaml')).toThrow(/^Not valid YAML \(line/);
    expect(() => parseData('  ', 'auto')).toThrow('The input is empty.');
  });
});
