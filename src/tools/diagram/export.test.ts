// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  diagramSize,
  fileUnit,
  inlineUses,
  MAX_INLINED,
  TOO_MANY_PARTS,
  fitsPdf,
  lengthPx,
  pdfFontWeight,
  pdfReady,
  pdfSize,
  pngDpi,
  pngSize,
  svgDownload,
  withGenericFont,
} from './export.ts';

function svg(attributes: string, inner = ''): Element {
  return new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${inner}</svg>`,
    'image/svg+xml',
  ).documentElement;
}

describe('sizes', () => {
  it('reads lengths in CSS px', () => {
    expect(lengthPx('480')).toBe(480);
    expect(lengthPx('12.5px')).toBe(12.5);
    expect(lengthPx('72pt')).toBe(96);
    expect(lengthPx('1in')).toBe(96);
    expect(lengthPx('2.54cm')).toBeCloseTo(96, 9);
    expect(lengthPx('100%')).toBeNull();
    expect(lengthPx('2em')).toBeNull();
    expect(lengthPx('0')).toBeNull();
    expect(lengthPx(null)).toBeNull();
  });

  it('uses width and height, or the viewBox', () => {
    expect(diagramSize(svg('width="480" height="216" viewBox="0 0 1 1"'))).toEqual({
      width: 480,
      height: 216,
    });
    const pt = diagramSize(svg('width="62pt" height="44pt"'));
    expect(pt?.width).toBeCloseTo(62 * (4 / 3), 9);
    expect(pt?.height).toBeCloseTo(44 * (4 / 3), 9);
    // Mermaid: width="100%" and the size in the viewBox.
    expect(diagramSize(svg('width="100%" viewBox="-8 -8 450.5 598"'))).toEqual({
      width: 450.5,
      height: 598,
    });
    expect(diagramSize(svg(''))).toBeNull();
  });

  it('sizes PNG files in whole pixels at 96 dpi per scale', () => {
    expect(pngSize({ width: 480, height: 216 }, 2)).toEqual({ width: 960, height: 432 });
    expect(pngSize({ width: 10.2, height: 0.1 }, 1)).toEqual({ width: 11, height: 1 });
    expect(pngDpi(1)).toBe(96);
    expect(pngDpi(4)).toBe(384);
  });

  it('sizes PDF pages at 0.75 pt per px', () => {
    expect(pdfSize({ width: 480, height: 216 })).toEqual({ width: 360, height: 162 });
    expect(fitsPdf({ width: 14_400, height: 10 })).toBe(true);
    expect(fitsPdf({ width: 14_401, height: 10 })).toBe(false);
  });
});

describe('svgDownload', () => {
  it('keeps px for WaveDrom and Mermaid', () => {
    const file = svgDownload(svg('width="100%" style="max-width: 450px;" viewBox="0 0 450 598"'));
    expect(file).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<svg/);
    expect(file).toContain('width="450px"');
    expect(file).toContain('height="598px"');
    expect(file).not.toContain('max-width');
    expect(fileUnit(svg('width="480"'))).toBe('px');
  });

  it('keeps pt for Graphviz', () => {
    const element = svg('width="62pt" height="44pt" viewBox="0 0 62 44"');
    expect(fileUnit(element)).toBe('pt');
    const file = svgDownload(element);
    expect(file).toContain('width="62pt"');
    expect(file).toContain('height="44pt"');
  });
});

describe('PDF fonts', () => {
  it('ends font lists with a generic family', () => {
    expect(withGenericFont('Helvetica')).toBe('Helvetica, sans-serif');
    expect(withGenericFont('Times,serif')).toBe('Times,serif');
    expect(withGenericFont('"trebuchet ms", verdana, arial, sans-serif')).toBe(
      '"trebuchet ms", verdana, arial, sans-serif',
    );
  });

  it('fixes attributes, style attributes and style sheets in a copy', () => {
    const element = svg(
      'width="10" height="10"',
      '<style>text{font-family:Helvetica;font-size:11pt}</style><text font-family="B612">a</text><text style="font-family: Courier; fill: red">b</text>',
    );
    const copy = pdfReady(element);
    expect(copy.querySelector('style')?.textContent).toBe(
      'text{font-family:Helvetica, sans-serif;font-size:14.667px}',
    );
    expect(copy.querySelector('text')?.getAttribute('font-family')).toBe('B612, sans-serif');
    expect(copy.querySelectorAll('text')[1]?.getAttribute('style')).toBe(
      'font-family:Courier, sans-serif; fill: red',
    );
    expect(element.querySelector('text')?.getAttribute('font-family')).toBe('B612');
  });
});

describe('PDF text and references', () => {
  it('maps font weights to normal or bold', () => {
    expect(pdfFontWeight('500')).toBe('normal');
    expect(pdfFontWeight('600')).toBe('bold');
    expect(pdfFontWeight('bolder')).toBe('bold');
    expect(pdfFontWeight('lighter')).toBe('normal');
    expect(pdfFontWeight(' BOLD ')).toBe('bold');
    expect(pdfFontWeight('normal')).toBe('normal');
  });

  it('writes pt font sizes and odd weights so svg2pdf can use them', () => {
    const copy = pdfReady(
      svg(
        'width="10" height="10"',
        '<style>.h1{font-size:33pt;font-weight:bold}.p{font-weight:500 !important}</style>' +
          '<text font-size="8pt" font-weight="bolder" style="font-size: 12pt; font-weight: 300">a</text>',
      ),
    );
    expect(copy.querySelector('style')?.textContent).toBe(
      '.h1{font-size:44px;font-weight:bold}.p{font-weight:normal!important}',
    );
    const text = copy.querySelector('text');
    expect(text?.getAttribute('font-size')).toBe('10.667px');
    expect(text?.getAttribute('font-weight')).toBe('bold');
    expect(text?.getAttribute('style')).toBe('font-size:16px; font-weight:normal');
  });

  it('renames ids that start with a digit, with every reference', () => {
    const copy = pdfReady(
      svg(
        'xmlns:xlink="http://www.w3.org/1999/xlink" width="10" height="10"',
        '<defs><marker id="arrow"/><linearGradient id="1g"/></defs>' +
          '<path marker-end="url(#arrow)" fill="url(#1g)" style="stroke:url(\'#1g\')"/>',
      ),
    );
    const ids = [...copy.querySelectorAll('[id]')].map((node) => node.getAttribute('id'));
    expect(ids).toEqual(['arrow', 'pdf-id-1']);
    const path = copy.querySelector('path[marker-end]');
    expect(path?.getAttribute('marker-end')).toBe('url(#arrow)');
    expect(path?.getAttribute('fill')).toBe('url(#pdf-id-1)');
    expect(path?.getAttribute('style')).toBe("stroke:url('#pdf-id-1')");
  });

  it('skips new names that the drawing already uses', () => {
    const copy = pdfReady(
      svg(
        'width="10" height="10"',
        '<linearGradient id="pdf-id-1"/><linearGradient id="2a"/><linearGradient id="pdf-id-2"/><linearGradient id="3b"/><rect fill="url(#2a)" stroke="url(#3b)"/>',
      ),
    );
    const ids = [...copy.querySelectorAll('[id]')].map((node) => node.getAttribute('id'));
    expect(ids).toEqual(['pdf-id-1', 'pdf-id-3', 'pdf-id-2', 'pdf-id-4']);
    expect(copy.querySelector('rect')?.getAttribute('fill')).toBe('url(#pdf-id-3)');
    expect(copy.querySelector('rect')?.getAttribute('stroke')).toBe('url(#pdf-id-4)');
  });

  it('replaces each use with a copy of its target in a moved group', () => {
    const root = svg(
      'xmlns:xlink="http://www.w3.org/1999/xlink" width="10" height="10"',
      '<defs><g id="000"><path d="M0,20 20,0" class="s2"/></g><g id="pair"><use xlink:href="#000"/><use href="#000" x="20"/></g>' +
        '<symbol id="sym"><circle r="1"/></symbol></defs>' +
        '<use xlink:href="#000" transform="translate(5,6)" class="lane"/><use href="#pair" x="40" y="2"/>' +
        '<use href="#sym"/><use href="#missing"/>',
    );
    inlineUses(root);
    expect([...root.querySelectorAll('use')].filter((use) => !use.closest('defs'))).toHaveLength(0);
    const groups = [...root.children].filter((node) => node.localName === 'g');
    expect(groups.map((group) => group.getAttribute('transform'))).toEqual([
      'translate(5,6)',
      'translate(40,2)',
      null,
    ]);
    expect(groups[0]?.getAttribute('class')).toBe('lane');
    expect(groups[0]?.querySelector('path')?.getAttribute('d')).toBe('M0,20 20,0');
    // The nested uses in #pair are replaced too.
    expect(groups[1]?.querySelectorAll('path')).toHaveLength(2);
    expect(groups[1]?.querySelectorAll('g[transform="translate(20,0)"] path')).toHaveLength(1);
    // A symbol's children go straight into the group.
    expect(groups[2]?.firstElementChild?.localName).toBe('circle');
    // Only the originals keep their ids.
    expect(root.querySelectorAll('[id="000"]')).toHaveLength(1);
  });

  it('drops uses that would copy a part inside itself', () => {
    const k = 30;
    const many = (id: string) => Array.from({ length: k }, () => `<use href="#${id}"/>`).join('');
    const root = svg(
      'width="10" height="10"',
      `<defs><g id="a"><path d="M0 0"/>${many('b')}</g><g id="b"><path d="M1 1"/>${many('a')}</g></defs><use href="#a"/>`,
    );
    const started = performance.now();
    inlineUses(root);
    expect(performance.now() - started).toBeLessThan(2000);
    expect([...root.querySelectorAll('use')].filter((use) => !use.closest('defs'))).toHaveLength(0);
    // The top-level copy of #a holds k copies of #b, whose uses of #a are dropped.
    const top = [...root.children].find((node) => node.localName === 'g');
    expect(top?.querySelectorAll('path')).toHaveLength(1 + k);
  });

  it('refuses drawings whose copies would grow too large', () => {
    // Each level uses the one below ten times: 10^6 copies of the bottom part.
    const levels = Array.from({ length: 6 }, (_, level) => {
      const uses = Array.from({ length: 10 }, () => `<use href="#l${level + 1}"/>`).join('');
      return `<g id="l${level}">${uses}</g>`;
    }).join('');
    const root = svg(
      'width="10" height="10"',
      `<defs>${levels}<g id="l6"><path d="M0 0"/></g></defs><use href="#l0"/>`,
    );
    expect(() => inlineUses(root)).toThrow(TOO_MANY_PARTS);
    expect(MAX_INLINED).toBe(50_000);
  });

  it('copies parts as they were, in time that grows with the chain', () => {
    // A plain chain of 400 single uses, each part using the next.
    const parts = Array.from(
      { length: 400 },
      (_, index) => `<g id="p${index}"><path d="M${index} 0"/><use href="#p${index + 1}"/></g>`,
    ).join('');
    const root = svg(
      'width="10" height="10"',
      `<defs>${parts}<g id="p400"/></defs><use href="#p0"/>`,
    );
    const started = performance.now();
    inlineUses(root);
    expect(performance.now() - started).toBeLessThan(2000);
    const top = [...root.children].find((node) => node.localName === 'g');
    expect(top?.querySelectorAll('path')).toHaveLength(400);
    // The originals in defs keep their uses, untouched.
    expect(root.querySelector('#p0 > use')?.getAttribute('href')).toBe('#p1');
  });

  it('replaces uses inside markers where they are', () => {
    const root = svg(
      'width="10" height="10"',
      '<defs><path id="tip" d="M0 0L5 5"/><marker id="m"><use href="#tip"/></marker></defs><path marker-end="url(#m)" d="M0 0"/>',
    );
    inlineUses(root);
    expect(root.querySelector('marker > g > path')?.getAttribute('d')).toBe('M0 0L5 5');
  });
});
