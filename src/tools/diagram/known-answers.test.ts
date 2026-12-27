// @vitest-environment jsdom
// Fixed WaveDrom and Graphviz sources, drawn, cleaned and compared with the
// reviewed files in tests/fixtures/diagram/. Mermaid's output depends on the
// browser's text measurement, so its files are compared in tests/diagram.spec.ts.
import { instance } from '@viz-js/viz';
import { describe, expect, it } from 'vitest';
import { EXAMPLES } from './examples.ts';
import { graphvizJob } from './graphviz.ts';
import { sanitizeSvg } from './sanitize.ts';
import { parseWaveJson, renderWave } from './wavedrom.ts';

const FIXTURES = '../../../tests/fixtures/diagram';

function source(id: string): string {
  const example = EXAMPLES.find((entry) => entry.id === id);
  if (!example) throw new Error(`no example ${id}`);
  return example.source;
}

/** The cleaned drawing as indented XML, one element per line. */
function normalized(markup: string): string {
  const xml = new XMLSerializer().serializeToString(sanitizeSvg(markup));
  return `${xml.replace(/></g, '>\n<')}\n`;
}

describe('WaveDrom', () => {
  for (const id of ['timing', 'register', 'logic']) {
    it(`draws the ${id} example`, async () => {
      const svg = renderWave(parseWaveJson(source(id)), { skin: 'default', dark: false }).svg;
      await expect(normalized(svg)).toMatchFileSnapshot(`${FIXTURES}/wavedrom-${id}.svg`);
    });
  }

  it('draws the timing example with the narrow skin', async () => {
    const svg = renderWave(parseWaveJson(source('timing')), { skin: 'narrow', dark: false }).svg;
    await expect(normalized(svg)).toMatchFileSnapshot(`${FIXTURES}/wavedrom-timing-narrow.svg`);
  });
});

describe('Graphviz', () => {
  it('draws the state machine example', async () => {
    const viz = await instance();
    const job = graphvizJob(1, { source: source('fsm'), engine: 'dot' });
    const svg = viz.renderString(job.source, {
      format: 'svg',
      engine: job.engine,
      graphAttributes: job.graphAttributes,
    });
    await expect(normalized(svg)).toMatchFileSnapshot(`${FIXTURES}/graphviz-fsm.svg`);
  });

  it('draws with every engine', async () => {
    const viz = await instance();
    for (const engine of ['dot', 'neato', 'fdp', 'sfdp', 'circo', 'twopi', 'osage', 'patchwork']) {
      const svg = viz.renderString(source('fsm'), { format: 'svg', engine });
      expect(sanitizeSvg(svg).querySelectorAll('g.node')).toHaveLength(6);
    }
  });
});
