import type { ToolMeta } from '../types';

export default {
  name: 'Diff Checker',
  path: 'diff/',
  description:
    'Compare two texts or files side by side, with changed words highlighted. Export a patch.',
  keywords: [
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
  icon: 'M9 3v8 M5 7h8 M11 17h8',
  formats: ['txt', 'patch'],
} satisfies ToolMeta;
