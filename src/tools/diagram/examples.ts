// Examples for the examples menu. The first one of each language is also the
// source a language starts with.

import type { Language } from './languages';

export interface Example {
  id: string;
  label: string;
  language: Language;
  source: string;
}

export const EXAMPLES: readonly Example[] = [
  {
    id: 'timing',
    label: 'WaveDrom: clock, data and bus',
    language: 'wavedrom',
    source: `{
  signal: [
    { name: 'clk', wave: 'p.....|...' },
    { name: 'data', wave: 'x.345x|=.x', data: ['head', 'body', 'tail', 'data'] },
    { name: 'req', wave: '0.1..0|1.0', node: '..a.......' },
    {},
    { name: 'ack', wave: '1.....|01.', node: '.......b..' },
  ],
  edge: ['a~>b ack'],
  head: { text: 'Bus transfer', tick: 0 },
}
`,
  },
  {
    id: 'register',
    label: 'WaveDrom: 32-bit control register',
    language: 'wavedrom',
    source: `{
  reg: [
    { bits: 1, name: 'EN' },
    { bits: 1, name: 'IE' },
    { bits: 2, name: 'MODE', attr: 'RW' },
    { bits: 4, name: 'PRESCALE', type: 4 },
    { bits: 8, name: 'reserved', type: 1 },
    { bits: 12, name: 'COUNT', type: 3, attr: 'RO' },
    { bits: 3, name: 'reserved', type: 1 },
    { bits: 1, name: 'LOCK', type: 2 },
  ],
  config: { lanes: 2, hspace: 720 },
}
`,
  },
  {
    id: 'logic',
    label: 'WaveDrom: logic',
    language: 'wavedrom',
    source: `{
  assign: [
    ['sum', ['^', 'a', 'b', 'cin']],
    ['cout', ['|', ['&', 'a', 'b'], ['&', 'cin', ['^', 'a', 'b']]]],
  ],
}
`,
  },
  {
    id: 'fsm',
    label: 'Graphviz: state machine',
    language: 'dot',
    source: `digraph uart_rx {
  rankdir=LR;
  node [shape=circle, fontname="Helvetica", fontsize=12];
  edge [fontname="Helvetica", fontsize=10];

  reset [shape=point];
  IDLE [shape=doublecircle];

  reset -> IDLE;
  IDLE -> IDLE [label="rx = 1"];
  IDLE -> START [label="rx = 0"];
  START -> IDLE [label="glitch"];
  START -> DATA [label="mid-bit"];
  DATA -> DATA [label="bit < 7"];
  DATA -> STOP [label="bit = 7"];
  STOP -> IDLE [label="rx = 1"];
  STOP -> ERROR [label="rx = 0"];
  ERROR -> IDLE [label="rx = 1"];
}
`,
  },
  {
    id: 'sequence',
    label: 'Mermaid: sequence diagram',
    language: 'mermaid',
    source: `sequenceDiagram
  participant B as Browser
  participant S as Server
  B->>S: GET /index.html
  S-->>B: 200 OK
  B->>S: GET /app.js
  alt cached
    S-->>B: 304 Not Modified
  else changed
    S-->>B: 200 OK
  end
  Note over B: Runs app.js
`,
  },
  {
    id: 'flowchart',
    label: 'Mermaid: flowchart',
    language: 'mermaid',
    source: `flowchart TD
  A[Change] --> B{Tests pass?}
  B -- yes --> C[Review]
  B -- no --> D[Fix]
  D --> B
  C --> E{Approved?}
  E -- yes --> F[Merge]
  E -- no --> D
`,
  },
];

/** The source a language starts with: its first example. */
export function starterSource(language: Language): string {
  return EXAMPLES.find((example) => example.language === language)?.source ?? '';
}
