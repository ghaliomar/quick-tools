import { describe, expect, it } from 'vitest';
import { patchFileName, patchNames } from './names';
import { contextLines, defaultSettings, parseSettings, STORAGE_KEY } from './settings';

describe('settings', () => {
  it('are saved under the same key as before the port', () => {
    expect(STORAGE_KEY).toBe('quick-tools:diff');
  });

  it('default to the unified view on narrow screens', () => {
    expect(defaultSettings(500).view).toBe('uni');
    expect(defaultSettings(1200).view).toBe('sbs');
  });

  it('read the saved shape', () => {
    const saved = {
      view: 'uni',
      inline: 'chars',
      context: 'all',
      ignWs: true,
      ignCase: false,
      ignBlank: true,
    };
    expect(parseSettings(saved)).toEqual(saved);
  });

  it('fall back value by value', () => {
    expect(parseSettings({ view: 'x', inline: 7, context: '5' })).toEqual({
      view: 'sbs',
      inline: 'words',
      context: '3',
      ignWs: false,
      ignCase: false,
      ignBlank: false,
    });
    expect(parseSettings('sbs')).toBeUndefined();
  });

  it('turn the context into a line count', () => {
    expect(contextLines('10')).toBe(10);
    expect(contextLines('all')).toBe(Infinity);
  });
});

describe('patch names', () => {
  it('use the file names, or "original" and "changed"', () => {
    expect(patchNames('', '')).toEqual({ a: 'original', b: 'changed' });
    expect(patchNames('old.txt', '')).toEqual({ a: 'old.txt', b: 'changed' });
    expect(patchNames('x.ini', 'x.ini')).toEqual({ a: 'a/x.ini', b: 'b/x.ini' });
  });

  it('name the download after the changed file', () => {
    expect(patchFileName('', '')).toBe('changes.patch');
    expect(patchFileName('a.txt', '')).toBe('a.patch');
    expect(patchFileName('a.txt', 'b.tar.gz')).toBe('b.tar.patch');
    expect(patchFileName('', '.bashrc')).toBe('changes.patch');
  });
});
