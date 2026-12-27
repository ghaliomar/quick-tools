// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  diagramSize,
  fileUnit,
  fitsPdf,
  lengthPx,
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
      'text{font-family:Helvetica, sans-serif;font-size:11pt}',
    );
    expect(copy.querySelector('text')?.getAttribute('font-family')).toBe('B612, sans-serif');
    expect(copy.querySelectorAll('text')[1]?.getAttribute('style')).toBe(
      'font-family:Courier, sans-serif; fill: red',
    );
    expect(element.querySelector('text')?.getAttribute('font-family')).toBe('B612');
  });
});
