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
} satisfies ToolMeta;
