import { describe, expect, it } from 'vitest';
import { isRejected, type Encoded } from '../types.ts';
import { code128Values, FNC1 } from './code128.ts';
import { GS1_AI } from './gs1-ai.ts';
import { gs1128, parseGS1, readable, validDate } from './gs1128.ts';

const fnc1Count = (values: number[]) => values.filter((v) => v === 102).length;

describe('GS1-128', () => {
  it('starts with FNC1 and needs no separator after fixed-length elements', () => {
    const enc = gs1128('(01)09501101530003(17)261231', { year: 2026 }) as Encoded;
    expect(enc.value).toBe('(01)09501101530003(17)261231');
    expect(enc.dataChars).toBe(24);
    const codes = [FNC1, ...Array.from('0109501101530003' + '17261231', (c) => c.charCodeAt(0))];
    const values = code128Values(codes) ?? [];
    expect(values.slice(0, 3)).toEqual([105, 102, 1]);
    expect(fnc1Count(values)).toBe(1);
    expect(enc.notes[0]?.text).toBe('GTIN 09501101530003 · USE BY 2026-12-31');
  });

  it('puts FNC1 after every variable-length element except the last', () => {
    const enc = gs1128('(10)ABC(21)X1(01)09501101530003', { year: 2026 }) as Encoded;
    // AIs and data (3 + 2 + 2 + 2 + 2 + 14) plus two separators.
    expect(enc.dataChars).toBe(27);
    const codes = [FNC1];
    for (const part of ['10ABC', '21X1', '0109501101530003']) {
      codes.push(...Array.from(part, (c) => c.charCodeAt(0)));
      if (part !== '0109501101530003') codes.push(FNC1);
    }
    expect(fnc1Count(code128Values(codes) ?? [])).toBe(3);
    expect(enc.symbols).toBe((code128Values(codes) ?? []).length);
  });

  it('accepts the GS1 SSCC example', () => {
    expect(isRejected(gs1128('(00)106141411234567897'))).toBe(false);
  });

  it('checks check digits and offers the fix in the whole string', () => {
    expect(parseGS1('(01)09501101530004(10)A')).toEqual({
      error: 'The check digit of (01) GTIN should be 3, not 4.',
      fix: '(01)09501101530003(10)A',
    });
  });

  it('checks dates, lengths, characters and spaces', () => {
    expect(validDate('261231', 'd')).toBe(true);
    expect(validDate('261200', 'd')).toBe(true);
    expect(validDate('240229', 'd')).toBe(true);
    expect(validDate('250229', 'd')).toBe(false);
    expect(validDate('2612311260', 'dt')).toBe(false);
    // DD may be 00 (a whole month) only in plain dates.
    expect(validDate('2612001200', 'dt')).toBe(false);
    expect(validDate('26120012', 'dh')).toBe(false);
    expect(isRejected(gs1128('(7003)2612001200'))).toBe(true);
    expect(isRejected(gs1128('(8008)26120012'))).toBe(true);
    expect(isRejected(gs1128('(7003)2612011200'))).toBe(false);
    expect(isRejected(gs1128('(8008)26120112'))).toBe(false);
    expect(isRejected(gs1128('(17)261200'))).toBe(false);
    expect(isRejected(gs1128('(17)261332'))).toBe(true);
    expect(isRejected(gs1128('(01)0950110153000'))).toBe(true);
    expect(isRejected(gs1128('(10)AB CD'))).toBe(true);
    expect(isRejected(gs1128('(10)AB#'))).toBe(true);
  });

  it('refuses AIs of the wrong length or that do not exist', () => {
    expect(parseGS1('(310)123456')).toMatchObject({
      error: expect.stringContaining('have 4 digits'),
    });
    expect(parseGS1('(23)1')).toMatchObject({ error: expect.stringContaining('have 3 digits') });
    expect(parseGS1('(3106)123456')).toMatchObject({
      error: expect.stringContaining('0 to 5 decimals'),
    });
    expect(parseGS1('(05)1')).toMatchObject({
      error: expect.stringContaining('no AIs start with 05'),
    });
  });

  it('accepts unknown AIs in valid ranges with a warning', () => {
    const enc = gs1128('(7010)ABC') as Encoded;
    expect(enc.notes.some((n) => n.kind === 'warning' && n.text.includes('(7010)'))).toBe(true);
  });

  it('reminds that (02) and (37) go together', () => {
    const enc = gs1128('(02)09501101530003') as Encoded;
    expect(enc.notes.some((n) => n.text.startsWith('(02) CONTENT should be used'))).toBe(true);
  });

  it('allows an AI to repeat only with the same data', () => {
    expect(isRejected(gs1128('(10)A(10)B'))).toBe(true);
    expect(isRejected(gs1128('(10)A(10)A'))).toBe(false);
  });

  it('knows the measures with 0 to 5 decimals and the amounts with 0 to 9', () => {
    expect(GS1_AI['3105']?.title).toBe('NET WEIGHT (kg), 5 decimals');
    expect(GS1_AI['3106']).toBeUndefined();
    expect(GS1_AI['3929']?.title).toBe('PRICE');
    expect(Object.keys(GS1_AI).length).toBeGreaterThan(390);
  });

  it('reads two-digit years within 49 years before and 50 after', () => {
    const e = (value: string) => ({ ai: '17', value, title: 'USE BY' });
    expect(readable(e('261200'), 2026)).toBe('2026-12');
    expect(readable(e('760101'), 2026)).toBe('2076-01-01');
    expect(readable(e('770101'), 2026)).toBe('1977-01-01');
  });
});
