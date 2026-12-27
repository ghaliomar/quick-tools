import {
  Binary,
  Bool,
  DateDay,
  Decimal,
  Field,
  Float64,
  Int32,
  Int64,
  List,
  Struct,
  TimeMicrosecond,
  TimestampMicrosecond,
  TimeUnit,
  Utf8,
} from 'apache-arrow';
import { describe, expect, it } from 'vitest';
import {
  blobText,
  dateText,
  decimalText,
  exactTimestampText,
  intervalText,
  isNumeric,
  timestampText,
  timeText,
  typeName,
  valueText,
} from './format';

describe('dates and times', () => {
  it('prints dates and timestamps in UTC', () => {
    expect(dateText(Date.UTC(2024, 0, 2))).toBe('2024-01-02');
    expect(dateText(Date.UTC(-43, 2, 15))).toBe('0044-03-15 (BC)');
    expect(timestampText(Date.UTC(2024, 0, 2, 3, 4, 5) + 0.123456 * 1000)).toBe(
      '2024-01-02 03:04:05.123456',
    );
    expect(timestampText(Date.UTC(2024, 0, 2, 3, 4, 5, 500))).toBe('2024-01-02 03:04:05.5');
    expect(timestampText(Date.UTC(1960, 0, 1, 0, 0, 0, 250))).toBe('1960-01-01 00:00:00.25');
  });

  it('prints times of day', () => {
    expect(timeText(3723000000n, TimeUnit.MICROSECOND)).toBe('01:02:03');
    expect(timeText(3723500000n, TimeUnit.MICROSECOND)).toBe('01:02:03.5');
    expect(timeText(59, TimeUnit.SECOND)).toBe('00:00:59');
  });

  it('prints intervals as DuckDB does', () => {
    expect(intervalText(14, 3, 5_000_000_000n)).toBe('1 year 2 months 3 days 00:00:05');
    expect(intervalText(0, 1, 0n)).toBe('1 day');
    expect(intervalText(0, 0, 0n)).toBe('00:00:00');
    expect(intervalText(0, 0, -90_000_000_000n)).toBe('-00:01:30');
  });
});

describe('decimalText', () => {
  it('places the decimal point', () => {
    expect(decimalText('125', 2)).toBe('1.25');
    expect(decimalText('-5', 3)).toBe('-0.005');
    expect(decimalText('42', 0)).toBe('42');
  });
});

describe('blobText', () => {
  it('escapes bytes outside printable ASCII', () => {
    expect(blobText(new Uint8Array([0x61, 0x00, 0xff, 0x5c]))).toBe('a\\x00\\xFF\\x5C');
  });
});

describe('valueText', () => {
  it('prints scalars', () => {
    expect(valueText(null, new Int32())).toBeNull();
    expect(valueText(true, new Bool())).toBe('true');
    expect(valueText(12345678901234n, new Int64())).toBe('12345678901234');
    expect(valueText(0.1, new Float64())).toBe('0.1');
    expect(valueText(Number.NaN, new Float64())).toBe('nan');
    expect(valueText(-Infinity, new Float64())).toBe('-inf');
    expect(valueText({ toString: () => '-125' }, new Decimal(2, 10, 128))).toBe('-1.25');
    expect(valueText(Date.UTC(2024, 0, 2), new DateDay())).toBe('2024-01-02');
    expect(valueText(Date.UTC(2024, 0, 2), new TimestampMicrosecond('UTC'))).toBe(
      '2024-01-02 00:00:00+00',
    );
    expect(valueText(1_000_000n, new TimeMicrosecond())).toBe('00:00:01');
    expect(valueText(new Uint8Array([0x78]), new Binary())).toBe('x');
  });

  it('prints lists and structs', () => {
    const list = new List(new Field('item', new Utf8(), true));
    expect(valueText(['a', null], list)).toBe('[a, NULL]');
    const struct = new Struct([new Field('a', new Int32()), new Field('b', new Utf8())]);
    expect(valueText({ a: 1, b: "it's" }, struct)).toBe("{'a': 1, 'b': 'it\\'s'}");
  });
});

describe('types', () => {
  it('names Arrow types as DuckDB does', () => {
    expect(typeName(new Int64())).toBe('BIGINT');
    expect(typeName(new Float64())).toBe('DOUBLE');
    expect(typeName(new Decimal(2, 10, 128))).toBe('DECIMAL(10,2)');
    expect(typeName(new Utf8())).toBe('VARCHAR');
    expect(typeName(new TimestampMicrosecond())).toBe('TIMESTAMP');
    expect(typeName(new List(new Field('item', new Int32(), true)))).toBe('INTEGER[]');
    expect(typeName(new Struct([new Field('a', new Int32())]))).toBe('STRUCT(a INTEGER)');
  });

  it('aligns numbers', () => {
    expect(isNumeric(new Int32())).toBe(true);
    expect(isNumeric(new Decimal(2, 10, 128))).toBe(true);
    expect(isNumeric(new Utf8())).toBe(false);
    expect(isNumeric(new DateDay())).toBe(false);
  });
});

describe('exactTimestampText', () => {
  it('keeps every digit of the stored unit', () => {
    expect(exactTimestampText(1704164645123456789n, TimeUnit.NANOSECOND)).toBe(
      '2024-01-02 03:04:05.123456789',
    );
    expect(exactTimestampText(1704164645n, TimeUnit.SECOND)).toBe('2024-01-02 03:04:05');
    expect(exactTimestampText(-1n, TimeUnit.MICROSECOND)).toBe('1969-12-31 23:59:59.999999');
  });
});
