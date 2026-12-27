import { describe, expect, it } from 'vitest';
import { tools } from './registry';

describe('tool registry', () => {
  it('finds every meta.ts', () => {
    const files = Object.keys(import.meta.glob('./*/meta.ts'));
    expect(tools.map((tool) => `./${tool.id}/meta.ts`).sort()).toEqual(files.sort());
  });

  it('has unique ids and paths', () => {
    expect(new Set(tools.map((tool) => tool.id)).size).toBe(tools.length);
    expect(new Set(tools.map((tool) => tool.path)).size).toBe(tools.length);
  });

  it('is sorted by name', () => {
    const names = tools.map((tool) => tool.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')));
  });

  describe.each(tools)('$id', (tool) => {
    it('has a folder name usable in URLs and storage keys', () => {
      expect(tool.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    });

    it('has a relative path to an HTML page or a folder', () => {
      expect(tool.path).toMatch(/^[a-z0-9-]+(\/|\.html)$/);
    });

    it('has a name and a description', () => {
      expect(tool.name.trim()).not.toBe('');
      expect(tool.description.trim()).not.toBe('');
    });

    it('has unique lowercase keywords', () => {
      for (const word of tool.keywords) expect(word).toMatch(/^\S+$/);
      for (const word of tool.keywords) expect(word).toBe(word.toLowerCase());
      expect(new Set(tool.keywords).size).toBe(tool.keywords.length);
    });

    it('lists file types as extensions or MIME types', () => {
      for (const type of tool.fileTypes)
        expect(type).toMatch(/^(\.[a-z0-9]+|[a-z]+\/[a-z0-9.+*-]+)$/);
    });

    it('lists network hosts as host names', () => {
      for (const host of tool.network) expect(host).toMatch(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/);
    });
  });
});
