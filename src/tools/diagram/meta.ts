import type { ToolMeta } from '../types';

export default {
  name: 'Diagram Scratchpad',
  path: 'diagram/',
  description:
    'Type WaveDrom, Graphviz or Mermaid source, see the diagram, save it as SVG, PNG or PDF.',
  keywords: [
    'diagram',
    'wavedrom',
    'timing',
    'waveform',
    'register',
    'bitfield',
    'graphviz',
    'dot',
    'graph',
    'mermaid',
    'flowchart',
    'sequence',
    'state',
    'machine',
    'fsm',
    'svg',
    'png',
    'pdf',
  ],
  fileTypes: ['.json', '.json5', '.dot', '.gv', '.mmd', '.mermaid'],
  network: [],
  group: 'text-data',
  order: 2,
  icon: 'M3 4h6v5H3z M15 4h6v5h-6z M9 17h6v4H9z M6 9v3h12V9 M12 12v5',
  formats: ['svg', 'png', 'pdf'],
} satisfies ToolMeta;
