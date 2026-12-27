import { describe, expect, it } from 'vitest';
import { rewriteRtl } from './rtl';

// Words as Tesseract writes them: تعلم (062A 0639 0644 0645) and في (0641 064A), each with the
// space Tesseract adds after a word.
const learn = '<062A0639064406450020>';
const inWord = '<0641064A0020>';

describe('rewriteRtl', () => {
  it('leaves left-to-right text alone', () => {
    const content = 'BT 3 Tr 1 0 0 1 72 700 Tm /f-0-0 10 Tf 100 Tz [ <0048006900200020> ] TJ ET\n';
    expect(rewriteRtl(content)).toBe(content);
  });

  it('writes a mirrored word in visual order with an ordinary matrix', () => {
    // Four letters, each 0.5 * 10 * 1 = 5 wide: the word spans 80 to 100.
    const out = rewriteRtl(`BT 3 Tr -1 0 0 1 100 50 Tm /f-0-0 10 Tf 100 Tz [ ${learn} ] TJ ET`);
    expect(out).toBe('BT 3 Tr /f-0-0 10 Tf 100 Tz 1 0 0 1 80 50 Tm [ <064506440639062A> ] TJ ET\n');
  });

  it('draws the words of a right-to-left line from left to right', () => {
    // في follows تعلم 30 units to the left; at Tz 50 its two letters are 5 wide.
    const out = rewriteRtl(
      `BT -1 0 0 1 100 50 Tm /f-0-0 10 Tf 100 Tz [ ${learn} ] TJ 30 0 Td 50 Tz [ ${inWord} ] TJ ET`,
    );
    expect(out).toBe(
      'BT /f-0-0 10 Tf 50 Tz 1 0 0 1 65 50 Tm [ <064A0641> ] TJ ' +
        '/f-0-0 10 Tf 100 Tz 1 0 0 1 80 50 Tm [ <064506440639062A> ] TJ ET\n',
    );
  });

  it('puts a left-to-right word in its place on a right-to-left line', () => {
    // تعلم ends at 80; "PDF" (switching to an ordinary matrix) starts at 50; في is left of it.
    const out = rewriteRtl(
      `BT -1 0 0 1 100 50 Tm /f-0-0 10 Tf 100 Tz [ ${learn} ] TJ ` +
        '1 0 0 1 50 50 Tm [ <0050004400460020> ] TJ ' +
        `-1 0 0 1 45 50 Tm [ ${inWord} ] TJ ET`,
    );
    expect(out.match(/\d+(\.\d+)? 50 Tm/g)).toEqual(['35 50 Tm', '50 50 Tm', '80 50 Tm']);
  });

  it('starts a new line on a move off the baseline', () => {
    const out = rewriteRtl(
      `BT -1 0 0 1 100 50 Tm /f-0-0 10 Tf 100 Tz [ ${inWord} ] TJ 0 -20 Td [ ${learn} ] TJ ET`,
    );
    // Lines keep their order: the first line's word, then the second's.
    expect(out.match(/\d+ \d+ Tm/g)).toEqual(['90 50 Tm', '80 30 Tm']);
  });

  it('turns rotated lines back too', () => {
    // A line on a page turned 90 degrees: mirrored, its letters run down from (100, 50);
    // turned back, the word runs up from (100, 40).
    const out = rewriteRtl(`BT 0 -1 -1 0 100 50 Tm /f-0-0 10 Tf 100 Tz [ ${inWord} ] TJ ET`);
    expect(out).toContain('0 1 -1 0 100 40 Tm [ <064A0641> ] TJ');
  });

  it('leaves content it does not expect alone', () => {
    const literal = `BT -1 0 0 1 100 50 Tm /F1 10 Tf (abc) Tj ET`;
    expect(rewriteRtl(literal)).toBe(literal);
    const spacing = `BT -1 0 0 1 100 50 Tm /F1 10 Tf 2 Tc [ ${learn} ] TJ ET`;
    expect(rewriteRtl(spacing)).toBe(spacing);
  });
});
