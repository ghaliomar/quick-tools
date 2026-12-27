// @vitest-environment jsdom
// DOMPurify needs a full DOM; happy-dom lets everything through.
import { describe, expect, it } from 'vitest';
import {
  cleanStyleSheet,
  cssProblem,
  externalReference,
  MAX_USE_DEPTH,
  repetitionProblem,
  sanitizeSvg,
  TOO_MANY_ELEMENTS,
  TOO_REPETITIVE,
} from './sanitize.ts';
import { parseWaveJson, renderWave } from './wavedrom.ts';

const NS = 'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"';

function clean(inner: string, attributes = ''): string {
  const svg = sanitizeSvg(`<svg ${NS} viewBox="0 0 10 10" ${attributes}>${inner}</svg>`);
  return new XMLSerializer().serializeToString(svg);
}

describe('sanitizeSvg', () => {
  it('keeps ordinary drawings', () => {
    const out = clean(
      '<defs><marker id="m"><path d="M0 0L1 1"/></marker><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient></defs>' +
        '<g class="node"><title>a</title><rect fill="url(#g)" style="stroke:#000;stroke-width:1"/><path marker-end="url(#m)" d="M0 0"/><text xml:space="preserve" x="1">a &lt; b</text></g>' +
        '<a xlink:href="#node1"><use href="#m"/></a>',
    );
    expect(out).toContain('fill="url(#g)"');
    expect(out).toContain('marker-end="url(#m)"');
    expect(out).toContain('style="stroke:#000;stroke-width:1"');
    expect(out).toContain('<title>a</title>');
    expect(out).toContain('a &lt; b');
    expect(out).toContain('xlink:href="#node1"');
    expect(out).toContain('<use href="#m"/>');
  });

  it('removes scripts and event attributes', () => {
    const out = clean(
      '<script>alert(1)</script><rect onclick="alert(1)" onload="x()"/><g onmouseover="y()"/>',
      'onload="z()"',
    );
    expect(out).not.toMatch(/script|onclick|onload|onmouseover|alert/);
  });

  it('removes foreignObject and HTML', () => {
    const out = clean(
      '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml"><img src="x"/>hi</div></foreignObject><text>ok</text>',
    );
    expect(out).not.toMatch(/foreignObject|<div|<img/);
    expect(out).toContain('<text>ok</text>');
  });

  it('keeps only links into the document', () => {
    const out = clean(
      '<a href="javascript:alert(1)"><text>1</text></a><a xlink:href="JaVaScRiPt:alert(2)"><text>2</text></a>' +
        '<a href="https://evil.example/"><text>3</text></a><a href="data:text/html,x"><text>4</text></a>' +
        '<use href="https://evil.example/s.svg#x"/><use xlink:href="//evil.example/s.svg#y"/><a href="#ok"><text>5</text></a>',
    );
    expect(out).not.toMatch(/javascript|evil|data:/i);
    expect(out).toContain('href="#ok"');
  });

  it('removes images and feImage', () => {
    const out = clean(
      '<image href="https://evil.example/i.png"/><image xlink:href="data:image/png;base64,AAAA"/>' +
        '<filter id="f"><feImage href="https://evil.example/f.png"/><feGaussianBlur stdDeviation="1"/></filter>',
    );
    expect(out).not.toMatch(/image|evil|feImage/i);
    expect(out).toContain('feGaussianBlur');
  });

  it('removes url() values that point outside the document', () => {
    const out = clean(
      '<rect fill="url(https://evil.example/a.svg#g)"/><rect style="fill:url(\'//evil.example/b\')"/>' +
        '<rect filter="url(data:image/svg+xml,x)"/><rect style="background-image:image-set(\'x.png\' 1x)"/>' +
        '<rect fill="u\\72l(https://evil.example/c)"/><rect fill="url(#ok)"/>',
    );
    expect(out).not.toMatch(/evil|data:|image-set|\\72/);
    expect(out).toContain('fill="url(#ok)"');
  });

  it('checks every attribute as CSS', () => {
    const out = clean(
      '<rect mask="image(\'https://evil.example/m.png\')"/><rect clip-path="element(#x)"/>' +
        '<rect cursor="src(https://evil.example/c)"/><rect filter="cross-fade(a, b)"/><rect mask="url(#ok)"/>',
    );
    expect(out).not.toMatch(/evil|element\(|cross-fade/);
    expect(out).toContain('mask="url(#ok)"');
  });

  it('keeps text attributes that only look like CSS', () => {
    const out = clean(
      '<a xlink:href="#n" xlink:title="see path\\to or image(1)"><rect class="a\\b" id="x\\y" aria-label="element (2)"/></a>' +
        '<rect data-note="url(https://evil.example/x)"/>',
    );
    expect(out).toContain('xlink:title="see path\\to or image(1)"');
    expect(out).toContain('class="a\\b"');
    expect(out).toContain('aria-label="element (2)"');
    expect(out).not.toContain('evil');
  });

  it('cleans style sheets rule by rule', () => {
    const out = clean(
      '<style>@import url(https://evil.example/s.css); .a{fill:red} .b{background:url(https://evil.example/b.png)} @font-face{font-family:x;src:url(https://evil.example/f.woff)} .c{stroke:url(#m)}</style>',
    );
    expect(out).not.toMatch(/evil|@import|@font-face/);
    expect(out).toContain('.a{fill:red}');
    expect(out).toContain('.c{stroke:url(#m)}');
  });

  it('empties style sheets with escapes', () => {
    expect(
      clean('<style>.a{fill:red} .b{background:u\\72l(https://evil.example/x)}</style>'),
    ).not.toMatch(/evil|\\/);
  });

  it('refuses markup that is not SVG', () => {
    expect(() => sanitizeSvg('<div>hi</div>')).toThrow(/did not return an SVG/);
    expect(() => sanitizeSvg('')).toThrow(/did not return an SVG/);
  });

  it('reads Graphviz output with its XML prolog and doctype', () => {
    const svg = sanitizeSvg(
      '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN"\n "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<!-- Generated by graphviz -->\n' +
        `<svg width="62pt" height="44pt" viewBox="0.00 0.00 62.00 44.00" ${NS}><g id="graph0" class="graph"><text>a</text></g></svg>`,
    );
    expect(svg.getAttribute('width')).toBe('62pt');
    expect(svg.querySelector('text')?.textContent).toBe('a');
  });
});

describe('cssProblem', () => {
  it('accepts local references and plain CSS', () => {
    expect(cssProblem('fill:url(#a);stroke:url( "#b" )')).toBeNull();
    expect(cssProblem('.x{font-family:"trebuchet ms",verdana}')).toBeNull();
  });

  it('finds every way to load a file', () => {
    expect(cssProblem('fill:url(http://x)')).not.toBeNull();
    expect(cssProblem('fill:URL( x.png )')).not.toBeNull();
    expect(cssProblem('@import "x.css"')).not.toBeNull();
    expect(cssProblem('background:image-set("x.png" 1x)')).not.toBeNull();
    expect(cssProblem('background:-webkit-image-set("x.png" 1x)')).not.toBeNull();
    expect(cssProblem('background:cross-fade(a, b)')).not.toBeNull();
    expect(cssProblem('background:element(#x)')).not.toBeNull();
    expect(cssProblem('fill:\\75rl(x)')).not.toBeNull();
  });

  it('drops only the statements with problems', () => {
    expect(cleanStyleSheet('.a{x:1}.b{y:url(http://e)}.c{z:2}')).toBe('.a{x:1}.c{z:2}');
    expect(cleanStyleSheet('@media print{.a{x:url(http://e)}}.b{y:1}')).toBe('.b{y:1}');
    expect(cleanStyleSheet('.a{content:"}"}.b{y:url(http://e)}')).not.toContain('http');
  });
});

describe('externalReference', () => {
  function svg(inner: string): Element {
    return new DOMParser().parseFromString(`<svg ${NS}>${inner}</svg>`, 'image/svg+xml')
      .documentElement;
  }

  it('reports what refers outside', () => {
    expect(externalReference(svg('<rect fill="url(#a)"/>'))).toBeNull();
    expect(externalReference(svg('<image href="#a"/>'))).toMatch(/image/);
    expect(externalReference(svg('<a href="https://x"/>'))).toMatch(/href/);
    expect(externalReference(svg('<rect onclick="x"/>'))).toMatch(/event/);
    expect(externalReference(svg('<style>.a{fill:url(x)}</style>'))).toMatch(/style sheet/);
    expect(externalReference(svg('<rect style="fill:url(x)"/>'))).toMatch(/style/);
  });
});

describe('repetition', () => {
  const chain = (levels: number) =>
    Array.from(
      { length: levels },
      (_, index) => `<g id="c${index}"><use href="#c${index + 1}"/></g>`,
    ).join('') + `<g id="c${levels}"><rect width="1" height="1"/></g>`;

  it('allows ordinary uses and short chains', () => {
    expect(() => clean(`<defs>${chain(MAX_USE_DEPTH - 1)}</defs><use href="#c0"/>`)).not.toThrow();
    const bricks = Array.from({ length: 5000 }, (_, i) => `<use href="#b" x="${i}"/>`).join('');
    expect(() => clean(`<defs><g id="b"><path d="M0 0h1"/></g></defs>${bricks}`)).not.toThrow();
  });

  it('refuses chains of uses nested too deeply', () => {
    expect(() => clean(`<defs>${chain(MAX_USE_DEPTH + 1)}</defs><use href="#c0"/>`)).toThrow(
      TOO_REPETITIVE,
    );
    const started = performance.now();
    expect(() => clean(`<defs>${chain(3000)}</defs><use href="#c0"/>`)).toThrow(TOO_REPETITIVE);
    expect(performance.now() - started).toBeLessThan(3000);
  });

  it('refuses a few uses of parts full of uses, as too large', () => {
    const ten = (id: string) => Array.from({ length: 10 }, () => `<use href="#${id}"/>`).join('');
    // Six levels of ten: a million copies of the rectangle.
    const levels = [0, 1, 2, 3, 4, 5].map(
      (level) => `<g id="l${level}">${ten(`l${level + 1}`)}</g>`,
    );
    const svg = `<defs>${levels.join('')}<g id="l6"><rect/></g></defs><use href="#l0"/>`;
    expect(() => clean(svg)).toThrow(TOO_MANY_ELEMENTS);
  });

  it('passes a busy 64-lane WaveDrom diagram of 1,000 characters a lane', () => {
    const pattern = 'x=.2..0|1.x3=x';
    const wave = pattern.repeat(Math.ceil(1000 / pattern.length)).slice(0, 1000);
    const data = Array.from({ length: 400 }, (_, index) => `d${index}`);
    const lanes = Array.from({ length: 64 }, (_, index) => ({ name: `s${index}`, wave, data }));
    const drawn = renderWave(parseWaveJson(JSON.stringify({ signal: lanes })), {
      skin: 'default',
      dark: false,
    });
    expect(() => sanitizeSvg(drawn.svg)).not.toThrow();
  }, 60_000);

  it('drops cycles instead of following them', () => {
    const svg = new DOMParser().parseFromString(
      `<svg ${NS}><defs><g id="a"><use href="#b"/></g><g id="b"><use href="#a"/></g></defs><use href="#a"/></svg>`,
      'image/svg+xml',
    ).documentElement;
    expect(repetitionProblem(svg)).toBeNull();
  });
});
