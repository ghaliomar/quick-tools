import type { Tool, ToolGroup } from '../tools/types';

/** The lowercase words of a filter query. Spaces and commas separate words. */
export function queryWords(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
}

/**
 * The text a query is matched against: name, description, keywords, formats,
 * and "needs internet" or "offline" depending on whether the tool contacts any
 * host.
 */
function searchText(tool: Tool): string {
  const access = tool.network.length > 0 ? 'needs internet' : 'offline';
  return [tool.name, tool.description, ...tool.keywords, ...tool.formats, access]
    .join(' ')
    .toLowerCase();
}

/** Whether every word of the query appears somewhere in the tool's text. */
export function matchesQuery(tool: Tool, query: string): boolean {
  const text = searchText(tool);
  return queryWords(query).every((word) => text.includes(word));
}

/** The groups with only the tools that match, leaving out groups with no match. */
export function filterGroups(groups: readonly ToolGroup[], query: string): ToolGroup[] {
  return groups
    .map((group) => ({ ...group, tools: group.tools.filter((tool) => matchesQuery(tool, query)) }))
    .filter((group) => group.tools.length > 0);
}

/** What the live region reads out after the query changes. Empty while there is no query. */
export function matchSummary(query: string, count: number): string {
  if (queryWords(query).length === 0) return '';
  if (count === 0) return 'No tools match';
  return count === 1 ? '1 tool matches' : `${count} tools match`;
}
