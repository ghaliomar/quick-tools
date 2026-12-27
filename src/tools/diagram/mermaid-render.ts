// Draws Mermaid diagrams. This module is loaded with a dynamic import() the
// first time a Mermaid diagram is drawn, so the other languages never load
// Mermaid. Mermaid 12 measures text in the page, so it runs here rather than
// in a worker.

import mermaid from 'mermaid';
import { mermaidError } from './mermaid-errors';
import { MAX_SOURCE_BYTES } from './state';

/**
 * Settings a diagram's own front matter or %%{init}%% directive cannot
 * change: Mermaid's defaults, plus HTML labels (which put HTML in the SVG),
 * the sanitizer settings, and extra CSS and fonts (which could load files while
 * Mermaid draws in the page).
 */
export const SECURE_KEYS = [
  'secure',
  'securityLevel',
  'startOnLoad',
  'maxTextSize',
  'suppressErrorRendering',
  'maxEdges',
  'htmlLabels',
  'dompurifyConfig',
  'themeCSS',
  'fontFamily',
  'altFontFamily',
];

// Calls run one at a time and Mermaid removes its scratch elements after each,
// so one id serves every diagram. With deterministicIds the same source gives
// the same SVG.
const ID = 'diagram-mermaid';
let queue: Promise<unknown> = Promise.resolve();

/**
 * Mermaid's SVG markup for a source, drawn with `theme`. Calls run one after
 * another, since each sets Mermaid's global configuration first.
 */
export function renderMermaid(source: string, theme: string): Promise<string> {
  const next = queue.then(() => draw(source, theme));
  queue = next.catch(() => undefined);
  return next;
}

async function draw(source: string, theme: string): Promise<string> {
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    // Labels are SVG text: no foreignObject, and PNG and PDF see the same
    // labels as the preview.
    htmlLabels: false,
    flowchart: { htmlLabels: false },
    maxTextSize: MAX_SOURCE_BYTES,
    suppressErrorRendering: true,
    secure: SECURE_KEYS,
    theme: theme as 'default',
    deterministicIds: true,
    // Mermaid 12 lays out flowcharts and state diagrams with ELK unless told
    // otherwise, and ELK adds about 460 KB. Dagre is the default here; a
    // diagram can still ask for `layout: elk` in its front matter.
    layout: 'dagre',
  });
  try {
    const { svg } = await mermaid.render(ID, source);
    return svg;
  } catch (error) {
    throw mermaidError(error, source);
  } finally {
    // Mermaid removes its scratch elements, except after some errors.
    document.getElementById(ID)?.remove();
    document.getElementById(`d${ID}`)?.remove();
  }
}
