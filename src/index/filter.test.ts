import { describe, expect, it } from 'vitest';
import type { Tool, ToolGroup } from '../tools/types';
import { tools } from '../tools/registry';
import { filterGroups, matchesQuery, matchSummary, queryWords } from './filter';

function tool(id: string, name: string, extra: Partial<Tool> = {}): Tool {
  return {
    id,
    name,
    path: `${id}/`,
    description: `${name} description`,
    keywords: [],
    fileTypes: [],
    network: [],
    group: 'documents',
    order: 1,
    icon: 'M0 0h1',
    formats: [],
    ...extra,
  };
}

const pdf = tool('pdf', 'PDF Toolkit', { keywords: ['merge', 'sign'], formats: ['pdf'] });
const table = tool('table', 'Table Converter', { description: 'Spreadsheet cells to LaTeX.' });
const qr = tool('qr', 'QR Code Generator', { group: 'images-codes', formats: ['svg', 'eps'] });
const groups: ToolGroup[] = [
  { id: 'documents', name: 'Documents', tools: [pdf, table] },
  { id: 'images-codes', name: 'Images and codes', tools: [qr] },
];

describe('queryWords', () => {
  it('splits on spaces and commas and lowercases', () => {
    expect(queryWords('  PDF, Sign\tmerge ')).toEqual(['pdf', 'sign', 'merge']);
  });

  it('is empty for blank queries', () => {
    expect(queryWords(' , ')).toEqual([]);
  });
});

describe('matchesQuery', () => {
  it('matches everything when the query is empty', () => {
    expect(matchesQuery(pdf, '')).toBe(true);
  });

  it('matches the name, description, keywords and formats, ignoring case', () => {
    expect(matchesQuery(pdf, 'toolkit')).toBe(true);
    expect(matchesQuery(table, 'SPREADSHEET')).toBe(true);
    expect(matchesQuery(pdf, 'sign')).toBe(true);
    expect(matchesQuery(qr, 'eps')).toBe(true);
  });

  it('matches parts of words', () => {
    expect(matchesQuery(table, 'conv')).toBe(true);
  });

  it('needs every word to match', () => {
    expect(matchesQuery(pdf, 'pdf merge')).toBe(true);
    expect(matchesQuery(pdf, 'pdf latex')).toBe(false);
  });

  it('matches "offline" for tools without hosts and "internet" for tools with hosts', () => {
    const online = tool('net', 'Online', { network: ['example.com'] });
    expect(matchesQuery(pdf, 'offline')).toBe(true);
    expect(matchesQuery(pdf, 'internet')).toBe(false);
    expect(matchesQuery(online, 'needs internet')).toBe(true);
    expect(matchesQuery(online, 'offline')).toBe(false);
  });

  it('does not match the hosts themselves', () => {
    expect(matchesQuery(tool('net', 'Online', { network: ['example.com'] }), 'example')).toBe(
      false,
    );
  });

  it('does not match the id, path or file types', () => {
    expect(matchesQuery(tool('xyz', 'Name', { fileTypes: ['.abc'] }), 'abc')).toBe(false);
    expect(matchesQuery(tool('xyz', 'Name'), 'xyz')).toBe(false);
  });
});

describe('filterGroups', () => {
  it('keeps every group and tool for an empty query', () => {
    expect(filterGroups(groups, '')).toEqual(groups);
  });

  it('drops tools that do not match and groups left empty', () => {
    const result = filterGroups(groups, 'svg');
    expect(result.map((group) => group.id)).toEqual(['images-codes']);
    expect(result[0]?.tools).toEqual([qr]);
  });

  it('keeps the order within a group', () => {
    expect(filterGroups(groups, 'to')[0]?.tools).toEqual([pdf, table]);
  });

  it('returns no groups when nothing matches', () => {
    expect(filterGroups(groups, 'nothing-like-this')).toEqual([]);
  });
});

describe('matchSummary', () => {
  it('says nothing without a query', () => {
    expect(matchSummary('', 6)).toBe('');
    expect(matchSummary('  ', 6)).toBe('');
  });

  it('counts matches', () => {
    expect(matchSummary('a', 0)).toBe('No tools match');
    expect(matchSummary('a', 1)).toBe('1 tool matches');
    expect(matchSummary('a', 3)).toBe('3 tools match');
  });
});

describe('the registered tools', () => {
  // Words that used to be in the descriptions and are now keywords, so the
  // filter still finds the tool with them.
  it.each([
    ['rotate', 'pdf'],
    ['images', 'pdf'],
    ['json', 'table'],
    ['paste', 'table'],
    ['ean-8', 'barcode'],
    ['upc-e', 'barcode'],
    ['gs1', 'barcode'],
    ['add-ons', 'barcode'],
    ['code 39', 'barcode'],
    ['label', 'barcode'],
    ['sms', 'qr'],
    ['text', 'qr'],
    ['vcard', 'qr'],
    ['unified', 'diff'],
    ['patch', 'diff'],
  ])('finds %s in %s', (query, id) => {
    const found = tools.find((candidate) => candidate.id === id);
    if (!found) throw new Error(`no tool ${id}`);
    expect(matchesQuery(found, query)).toBe(true);
  });
});
