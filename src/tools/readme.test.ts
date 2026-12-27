import { describe, expect, it } from 'vitest';
import readme from '../../README.md?raw';
import { tools } from './registry';

const site = 'https://ghaliomar.com/quick-tools/';

interface Row {
  name: string;
  url: string;
  description: string;
}

/** The rows of the table under the README's "## Tools" heading. */
function toolTable(markdown: string): Row[] {
  const section = markdown.split(/^## Tools$/m)[1]?.split(/^#{2,3} /m)[0] ?? '';
  const rows: Row[] = [];
  for (const line of section.split('\n')) {
    const match = /^\| \[([^\]]+)\]\(([^)]+)\) \| (.+?) \|/.exec(line);
    if (match)
      rows.push({ name: match[1] ?? '', url: match[2] ?? '', description: match[3] ?? '' });
  }
  return rows;
}

describe('README tool table', () => {
  const rows = toolTable(readme);

  it('lists exactly the registered tools', () => {
    expect(rows.map((row) => row.name).sort()).toEqual(tools.map((tool) => tool.name).sort());
  });

  describe.each(tools)('$name', (tool) => {
    const row = rows.find((candidate) => candidate.name === tool.name);

    it('links to the page on the live site', () => {
      expect(row?.url).toBe(`${site}${tool.path}`);
    });

    it('has the description from meta.ts', () => {
      expect(row?.description).toBe(tool.description);
    });
  });
});
