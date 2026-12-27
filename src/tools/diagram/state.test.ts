import { describe, expect, it } from 'vitest';
import { EXAMPLES, starterSource } from './examples.ts';
import { baseName, languageForFile } from './languages.ts';
import {
  byteLength,
  DEFAULT_STATE,
  parseSaved,
  renderInput,
  sameInput,
  type DiagramState,
} from './state.ts';

describe('parseSaved', () => {
  it('rejects values that are not objects', () => {
    expect(parseSaved(null)).toBeUndefined();
    expect(parseSaved([])).toBeUndefined();
    expect(parseSaved('x')).toBeUndefined();
  });

  it('keeps known values and defaults the rest', () => {
    const state = parseSaved({
      language: 'mermaid',
      sources: { dot: 'digraph {}', mermaid: 42 },
      skin: 'narrow',
      engine: 'circo',
      theme: 'bogus',
      scale: '4',
      background: 'white',
      zoom: '100',
    });
    expect(state).toEqual({
      ...DEFAULT_STATE,
      language: 'mermaid',
      sources: { ...DEFAULT_STATE.sources, dot: 'digraph {}' },
      skin: 'narrow',
      engine: 'circo',
      scale: '4',
      background: 'white',
      zoom: '100',
    });
    expect(parseSaved({ language: 'd2' })?.language).toBe('wavedrom');
  });

  it('starts each language with its first example', () => {
    expect(DEFAULT_STATE.sources.wavedrom).toBe(starterSource('wavedrom'));
    expect(DEFAULT_STATE.sources.mermaid).toContain('sequenceDiagram');
    expect(EXAMPLES.map((example) => example.id)).toEqual([
      'timing',
      'register',
      'logic',
      'fsm',
      'sequence',
      'flowchart',
    ]);
  });
});

describe('render inputs', () => {
  const state: DiagramState = {
    ...DEFAULT_STATE,
    skin: 'lowkey',
    engine: 'neato',
    theme: 'forest',
  };

  it('takes the setting of the current language', () => {
    expect(renderInput(state, false).setting).toBe('lowkey');
    expect(renderInput({ ...state, language: 'dot' }, true)).toMatchObject({
      language: 'dot',
      setting: 'neato',
      dark: true,
    });
    expect(renderInput({ ...state, language: 'mermaid' }, false).setting).toBe('forest');
  });

  it('compares inputs', () => {
    const a = renderInput(state, false);
    expect(sameInput(a, { ...a })).toBe(true);
    expect(sameInput(a, { ...a, dark: true })).toBe(false);
    expect(sameInput(a, { ...a, source: 'x' })).toBe(false);
    expect(sameInput(a, null)).toBe(false);
    expect(sameInput(null, null)).toBe(true);
  });

  it('counts UTF-8 bytes', () => {
    expect(byteLength('aé東🙂')).toBe(1 + 2 + 3 + 4);
  });
});

describe('files', () => {
  it('picks the language from the extension', () => {
    expect(languageForFile('bus.json')).toBe('wavedrom');
    expect(languageForFile('bus.JSON5')).toBe('wavedrom');
    expect(languageForFile('fsm.gv')).toBe('dot');
    expect(languageForFile('fsm.dot')).toBe('dot');
    expect(languageForFile('flow.mmd')).toBe('mermaid');
    expect(languageForFile('flow.mermaid')).toBe('mermaid');
    expect(languageForFile('notes.txt')).toBeNull();
    expect(languageForFile('.json')).toBeNull();
  });

  it('names downloads after the file', () => {
    expect(baseName('uart rx.dot')).toBe('uart rx');
    expect(baseName('a.b.mmd')).toBe('a.b');
    expect(baseName('.mmd')).toBe('.mmd');
    expect(baseName(' .x')).toBe('diagram');
  });
});
