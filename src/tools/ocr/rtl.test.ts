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
    // Four letters and the space, each 0.5 * 10 * 1 = 5 wide: the word spans 80 to 100, with
    // its space from 75 to 80.
    const out = rewriteRtl(`BT 3 Tr -1 0 0 1 100 50 Tm /f-0-0 10 Tf 100 Tz [ ${learn} ] TJ ET`);
    expect(out).toBe(
      'BT 3 Tr /f-0-0 10 Tf 100 Tz 1 0 0 1 75 50 Tm [ <0020064506440639062A> ] TJ ET\n',
    );
  });

  it('draws the words of a right-to-left line from left to right', () => {
    // في follows تعلم 30 units to the left; at Tz 50 its two letters and space are 7.5 wide.
    const out = rewriteRtl(
      `BT -1 0 0 1 100 50 Tm /f-0-0 10 Tf 100 Tz [ ${learn} ] TJ 30 0 Td 50 Tz [ ${inWord} ] TJ ET`,
    );
    expect(out).toBe(
      'BT /f-0-0 10 Tf 50 Tz 1 0 0 1 62.5 50 Tm [ <0020064A0641> ] TJ ' +
        '/f-0-0 10 Tf 100 Tz 1 0 0 1 75 50 Tm [ <0020064506440639062A> ] TJ ET\n',
    );
  });

  it('puts a left-to-right word in its place on a right-to-left line', () => {
    // تعلم ends at 80; "PDF" (switching to an ordinary matrix) starts at 50; في is left of it.
    const out = rewriteRtl(
      `BT -1 0 0 1 100 50 Tm /f-0-0 10 Tf 100 Tz [ ${learn} ] TJ ` +
        '1 0 0 1 50 50 Tm [ <0050004400460020> ] TJ ' +
        `-1 0 0 1 45 50 Tm [ ${inWord} ] TJ ET`,
    );
    expect(out.match(/\d+(\.\d+)? 50 Tm/g)).toEqual(['30 50 Tm', '50 50 Tm', '75 50 Tm']);
  });

  it('starts a new line on a move off the baseline', () => {
    const out = rewriteRtl(
      `BT -1 0 0 1 100 50 Tm /f-0-0 10 Tf 100 Tz [ ${inWord} ] TJ 0 -20 Td [ ${learn} ] TJ ET`,
    );
    // Lines keep their order: the first line's word, then the second's.
    expect(out.match(/\d+ \d+ Tm/g)).toEqual(['85 50 Tm', '75 30 Tm']);
  });

  it('turns rotated lines back too', () => {
    // A line on a page turned 90 degrees: mirrored, its letters run down from (100, 50);
    // turned back, the word with its space runs up from (100, 35).
    const out = rewriteRtl(`BT 0 -1 -1 0 100 50 Tm /f-0-0 10 Tf 100 Tz [ ${inWord} ] TJ ET`);
    expect(out).toContain('0 1 -1 0 100 35 Tm [ <0020064A0641> ] TJ');
  });

  it('keeps words apart when their boxes touch', () => {
    // في is 2 letters wide (10 units) and دفتر starts right where it ends: there is no gap
    // for a reader to find, so the space before each word must be kept.
    const out = rewriteRtl(
      `BT -1 0 0 1 100 50 Tm /f-0-0 10 Tf 100 Tz [ ${inWord} ] TJ 10 0 Td [ <062F0641062A06310020> ] TJ ET`,
    );
    const words = [...out.matchAll(/\[ <([0-9A-F]+)> \] TJ/g)].map((m) => m[1]);
    // Drawn left to right: دفتر (reversed, after its space), then في.
    expect(words).toEqual(['00200631062A0641062F', '0020064A0641']);
  });

  it('leaves out direction marks inside right-to-left words', () => {
    // صغير. with Tesseract's LRM before the full stop: the five glyphs left span 75 to 100.
    const out = rewriteRtl(
      'BT -1 0 0 1 100 50 Tm /f-0-0 10 Tf 100 Tz [ <0635063A064A0631200E002E> ] TJ ET',
    );
    expect(out).toContain('1 0 0 1 75 50 Tm [ <002E0631064A063A0635> ] TJ');
  });

  it('leaves content it does not expect alone', () => {
    const literal = `BT -1 0 0 1 100 50 Tm /F1 10 Tf (abc) Tj ET`;
    expect(rewriteRtl(literal)).toBe(literal);
    const spacing = `BT -1 0 0 1 100 50 Tm /F1 10 Tf 2 Tc [ ${learn} ] TJ ET`;
    expect(rewriteRtl(spacing)).toBe(spacing);
  });
});
