import type { ToolMeta } from '../types';

export default {
  name: 'Table Converter',
  path: 'table.html',
  description:
    'Paste cells from a spreadsheet, CSV, Markdown or LaTeX and get LaTeX, Markdown, HTML, CSV, TSV or JSON. Merged cells included.',
  keywords: [
    'table',
    'tables',
    'csv',
    'tsv',
    'json',
    'excel',
    'sheets',
    'spreadsheet',
    'markdown',
    'md',
    'html',
    'latex',
    'tabular',
    'booktabs',
    'siunitx',
    'multirow',
    'multicolumn',
    'merged',
    'cells',
    'convert',
  ],
  fileTypes: ['.csv', '.tsv', '.tab', '.txt', '.md', '.markdown', '.tex'],
  network: [],
} satisfies ToolMeta;
