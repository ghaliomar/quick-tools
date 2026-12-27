import type { ToolMeta } from '../types';

export default {
  name: 'Diff Checker',
  path: 'diff/',
  description: 'Compare two texts or files, with changed words highlighted.',
  keywords: [
    'unified',
    'diff',
    'compare',
    'comparison',
    'difference',
    'text',
    'file',
    'code',
    'changes',
    'patch',
    'merge',
    'side',
    'by',
  ],
  fileTypes: ['text/*'],
  network: [],
  group: 'text-data',
  order: 1,
  icon: 'M9 5v8 M5 9h8 M11 19h8',
  formats: ['txt', 'patch'],
} satisfies ToolMeta;
