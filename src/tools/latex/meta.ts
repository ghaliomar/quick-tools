import type { ToolMeta } from '../types';

export default {
  name: 'LaTeX Scratchpad',
  path: 'latex.html',
  description:
    'Type an equation and see it rendered live. Copy a link or download it as SVG or PNG.',
  keywords: ['latex', 'tex', 'math', 'equation', 'formula', 'render', 'svg', 'png', 'codecogs'],
  fileTypes: [],
  network: ['fxtex.codecogs.com'],
} satisfies ToolMeta;
