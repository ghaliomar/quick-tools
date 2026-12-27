import { describe, expect, it } from 'vitest';
import { assembleText, baseName, lineLanguage, outputNames, tidyText } from './text';

describe('tidyText', () => {
  it('trims line ends and blank runs and keeps the order of characters', () => {
    expect(tidyText('\n\nOne  \r\nTwo\n\n\n\nThree\n\n')).toBe('One\nTwo\n\nThree');
    const arabic = 'مرحبا بالعالم\nHello';
    expect(tidyText(`${arabic}\n`)).toBe(arabic);
    expect(tidyText(arabic)).not.toMatch(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/);
    // Tesseract's marks around an Arabic line on a mixed page.
    expect(tidyText('Notes\n\u200fمرحبا بالعالم\u200f\n\u061cنص\u200e')).toBe(
      'Notes\nمرحبا بالعالم\nنص',
    );
  });
});

describe('assembleText', () => {
  it('gives one page without a marker', () => {
    expect(assembleText([{ label: 'Page 1', text: 'Hello' }])).toBe('Hello\n');
    expect(assembleText([{ label: 'Page 1', text: '' }])).toBe('');
    expect(assembleText([])).toBe('');
  });

  it('puts a marker line before each page', () => {
    expect(
      assembleText([
        { label: 'Page 1', text: 'First\nline' },
        { label: 'Page 2', text: '' },
        { label: 'Page 3', text: 'مرحبا' },
      ]),
    ).toBe('--- Page 1 ---\n\nFirst\nline\n\n--- Page 2 ---\n\n--- Page 3 ---\n\nمرحبا\n');
  });
});

describe('outputNames', () => {
  it('names files after the input', () => {
    expect(outputNames(['scan.pdf'])).toEqual({ txt: 'scan.txt', pdf: 'scan-ocr.pdf' });
    expect(outputNames(['photo.v2.JPG'])).toEqual({ txt: 'photo.v2.txt', pdf: 'photo.v2-ocr.pdf' });
    expect(outputNames(['a.png', 'b.png'])).toEqual({ txt: 'ocr.txt', pdf: 'ocr.pdf' });
    expect(baseName('.png')).toBe('.png');
    expect(baseName('')).toBe('ocr');
  });
});

describe('lineLanguage', () => {
  it('follows the first letter, as dir="auto" does', () => {
    expect(lineLanguage('تمت مناقشة خطة العمل')).toBe('ar');
    expect(lineLanguage('12. تمت مناقشة PDF')).toBe('ar');
    expect(lineLanguage('Budget for مكتبة next year')).toBeUndefined();
    expect(lineLanguage('Notes, 12 October')).toBeUndefined();
    expect(lineLanguage('١٢ ٣٤')).toBeUndefined();
  });
});
