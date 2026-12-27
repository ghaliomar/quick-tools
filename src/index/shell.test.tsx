import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import type { Tool } from '../tools/types';
import { IndexPage } from './IndexPage';
import { appPlaceholder, fillApp } from './shell';

const shell = `<body>${appPlaceholder}<script></script></body>`;

describe('fillApp', () => {
  it('puts the rendered page inside #app', () => {
    expect(fillApp(shell, '<p>x</p>')).toBe(
      '<body><div id="app"><p>x</p></div><script></script></body>',
    );
  });

  it('keeps replacement patterns in the rendered text as they are', () => {
    const tool: Tool = {
      id: 'cost',
      name: 'Cost $& Co',
      path: 'cost/',
      description: "Prices in $$, $' and $` stay put.",
      keywords: [],
      fileTypes: [],
      network: [],
      group: 'documents',
      order: 1,
      icon: 'M0 0h1',
      formats: ['txt'],
    };
    const rendered = renderToString(
      <IndexPage groups={[{ id: 'documents', name: 'Documents', tools: [tool] }]} />,
    );
    expect(rendered).toContain('$&amp;');
    expect(rendered).toContain('$$');
    // Plain concatenation, with no replacement patterns applied.
    const [before, after] = shell.split(appPlaceholder);
    expect(fillApp(shell, rendered)).toBe(`${before}<div id="app">${rendered}</div>${after}`);
  });

  it('fails when the shell has no #app element', () => {
    expect(() => fillApp('<body></body>', 'x')).toThrow(/no <div id="app">/);
  });
});
