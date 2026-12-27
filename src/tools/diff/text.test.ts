import { describe, expect, it } from 'vitest';
import {
  dominantEnding,
  fileTags,
  lineEndings,
  normalize,
  openedFile,
  sideText,
  splitLines,
} from './text';

describe('normalize', () => {
  it('drops a byte order mark and turns CRLF and CR into LF', () => {
    expect(normalize('\ufeffa\r\nb\rc\n')).toBe('a\nb\nc\n');
  });
});

describe('lineEndings', () => {
  it('names one style, a mix, or none', () => {
    expect(lineEndings('a\nb\n')).toBe('LF');
    expect(lineEndings('a\r\nb\r\n')).toBe('CRLF');
    expect(lineEndings('a\rb\r')).toBe('CR');
    expect(lineEndings('a\r\nb\n')).toBe('mixed');
    expect(lineEndings('abc')).toBe('none');
  });
});

describe('dominantEnding', () => {
  it('picks the most common line break, CRLF on a tie', () => {
    expect(dominantEnding('a\r\nb\r\nc\n')).toBe('CRLF');
    expect(dominantEnding('a\nb\nc\r\n')).toBe('LF');
    expect(dominantEnding('a\rb\rc\n')).toBe('CR');
    expect(dominantEnding('a\r\nb\n')).toBe('CRLF');
  });
});

describe('splitLines', () => {
  it('splits on any line break and reports a final one', () => {
    expect(splitLines('a\r\nb\n')).toEqual({ lines: ['a', 'b'], eol: true });
    expect(splitLines('a\nb')).toEqual({ lines: ['a', 'b'], eol: false });
    expect(splitLines('')).toEqual({ lines: [], eol: false });
    expect(splitLines('\ufeff')).toEqual({ lines: [], eol: false });
    expect(splitLines('\n')).toEqual({ lines: [''], eol: true });
  });
});

describe('opened files', () => {
  it('shows the text as a text box keeps it', () => {
    const f = openedFile('\ufeffone\r\ntwo\r\n');
    expect(f).toMatchObject({ endings: 'CRLF', dominant: 'CRLF', bom: true });
    expect(f.shown).toBe('one\ntwo\n');
    expect(fileTags(f)).toEqual(['CRLF', 'BOM']);
    expect(fileTags(openedFile('a\r\nb\n'))).toEqual(['mixed line endings']);
    expect(fileTags(openedFile('a\nb\n'))).toEqual([]);
  });

  it('stand for their exact text until edited', () => {
    const f = openedFile('\ufeffone\r\ntwo\r\n');
    expect(sideText(f.shown, f)).toBe('\ufeffone\r\ntwo\r\n');
  });

  it('keep their line breaks and byte order mark through edits', () => {
    const f = openedFile('\ufeffone\r\ntwo\r\n');
    expect(sideText('one\nthree\n', f)).toBe('\ufeffone\r\nthree\r\n');
    expect(sideText('', f)).toBe('');
    const mixed = openedFile('a\rb\rc\n');
    expect(sideText('a\nb\n', mixed)).toBe('a\rb\r');
  });

  it('do not apply without a file', () => {
    expect(sideText('x\n', null)).toBe('x\n');
  });
});
