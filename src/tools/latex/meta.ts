import type { ToolMeta } from '../types';

export default {
  name: 'LaTeX Scratchpad',
  path: 'latex.html',
  description: 'Type an equation, see it rendered, save it as SVG or PNG.',
  keywords: ['latex', 'tex', 'math', 'equation', 'formula', 'render', 'svg', 'png', 'codecogs'],
  fileTypes: [],
  network: ['fxtex.codecogs.com'],
  group: 'documents',
  order: 3,
  icon: 'M17 5H7l6 7-6 7h10',
  formats: ['svg', 'png'],
} satisfies ToolMeta;
