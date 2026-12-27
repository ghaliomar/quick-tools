import { describe, expect, it } from 'vitest';
import readme from '../../README.md?raw';
import { groups, tools } from './registry';

const site = 'https://ghaliomar.com/quick-tools/';

interface Row {
  name: string;
  url: string;
  description: string;
  network: string;
}

/** The cells of a Markdown table row, split on `|` that is not escaped as `\|`. */
function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());
}

/** The rows of the table under the README's "## Tools" heading. */
function toolTable(markdown: string): Row[] {
  const section = markdown.split(/^## Tools$/m)[1]?.split(/^#{2,3} /m)[0] ?? '';
  const rows: Row[] = [];
  for (const line of section.split('\n')) {
    if (!line.startsWith('|')) continue;
    const [first = '', description = '', network = ''] = cells(line);
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(first);
    if (link) rows.push({ name: link[1] ?? '', url: link[2] ?? '', description, network });
  }
  return rows;
}

describe('README tool table', () => {
  const rows = toolTable(readme);

  it('lists exactly the registered tools, in index order', () => {
    const order = groups.flatMap((group) => group.tools.map((tool) => tool.name));
    expect(rows.map((row) => row.name)).toEqual(order);
    expect([...order].sort()).toEqual(tools.map((tool) => tool.name).sort());
  });

  describe.each(tools)('$name', (tool) => {
    const row = rows.find((candidate) => candidate.name === tool.name);

    it('links to the page on the live site', () => {
      expect(row?.url).toBe(`${site}${tool.path}`);
    });

    it('has the description from meta.ts', () => {
      expect(row?.description).toBe(tool.description);
    });

    it('says whether the tool needs internet, as its network list does', () => {
      if (tool.network.length === 0) expect(row?.network).toBe('Works fully offline');
      else expect(row?.network).toMatch(/^Needs internet/);
    });
  });
});
