// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  EXPORT_INK,
  fitsCanvas,
  MAX_PNG_AREA,
  MAX_PNG_SIDE,
  pngDownloadSize,
  pngSize,
  pointSize,
  svgDownload,
  svgFile,
  viewBoxSize,
} from './export.ts';

// Shaped like MathJax's SVG output for x^2.
const MATHJAX_SVG = `<svg style="vertical-align: -0.025ex;" xmlns="http://www.w3.org/2000/svg" width="2.282ex" height="1.912ex" role="img" focusable="false" viewBox="0 -833.9 1008.6 844.9"><g stroke="currentColor" fill="currentColor" stroke-width="0" transform="scale(1,-1)"><g data-mml-node="math" data-latex="x^2"><g data-mml-node="mi"><path data-c="1D465" d="M58 278L72 278Z"></path></g><g data-mml-node="mn" transform="translate(605,363) scale(0.707)"><path data-c="32" d="M109 429Z"></path></g><rect width="10" height="10" fill="red"></rect></g></g></svg>`;

function mathjaxSvg(markup = MATHJAX_SVG): Element {
  const holder = document.createElement('div');
  holder.innerHTML = markup;
  const svg = holder.firstElementChild;
  if (!svg) throw new Error('no svg');
  return svg;
}

function parse(file: string): Element {
  const doc = new DOMParser().parseFromString(
    file.replace(/^<\?xml[^>]*>\s*/, ''),
    'image/svg+xml',
  );
  return doc.documentElement;
}

describe('sizes', () => {
  it('reads the viewBox', () => {
    expect(viewBoxSize(mathjaxSvg())).toEqual({ width: 1008.6, height: 844.9 });
    expect(viewBoxSize(mathjaxSvg('<svg viewBox="0 0 0 10"></svg>'))).toBeNull();
    expect(viewBoxSize(mathjaxSvg('<svg></svg>'))).toBeNull();
  });

  it('sizes files for 10 pt text times the size factor', () => {
    // 1000 units are one em, which is 10 pt.
    expect(pointSize({ width: 2000, height: 1000 })).toEqual({ width: 20, height: 10 });
    expect(pointSize({ width: 2000, height: 1000 }, 1.2)).toEqual({ width: 24, height: 12 });
    // \Large is 14.4 pt.
    expect(pointSize({ width: 1000, height: 1000 }, 1.44).width).toBeCloseTo(14.4, 9);
  });

  it('gives whole pixels at 300 dpi, rounded up', () => {
    // 7.2 pt is 0.1 in, which is 30 px at 300 dpi.
    expect(pngSize({ width: 720, height: 1440 })).toEqual({ width: 30, height: 60 });
    expect(pngSize({ width: 721, height: 1 })).toEqual({ width: 31, height: 1 });
    expect(pngSize({ width: 720, height: 720 }, 1, 600)).toEqual({ width: 60, height: 60 });
    expect(pngSize({ width: 720, height: 720 }, 2)).toEqual({ width: 60, height: 60 });
  });

  it('refuses sizes larger than a canvas', () => {
    expect(fitsCanvas({ width: MAX_PNG_SIDE, height: 10 })).toBe(true);
    expect(fitsCanvas({ width: MAX_PNG_SIDE + 1, height: 10 })).toBe(false);
    expect(fitsCanvas({ width: 4096, height: 4096 })).toBe(true);
    expect(fitsCanvas({ width: 4097, height: 4096 })).toBe(false);
    expect(MAX_PNG_AREA).toBe(16_777_216);
  });
});

describe('svgFile', () => {
  it('writes a standalone file with black ink', () => {
    const file = svgFile(mathjaxSvg(), { width: 10.086, height: 8.449 }, 'pt');
    expect(file.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg')).toBe(true);
    expect(file).not.toContain('currentColor');
    expect(file).not.toContain('data-');
    expect(file).not.toMatch(/role=|focusable=|style=/);
    const svg = parse(file);
    expect(svg.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(svg.getAttribute('width')).toBe('10.086pt');
    expect(svg.getAttribute('height')).toBe('8.449pt');
    expect(svg.getAttribute('viewBox')).toBe('0 -833.9 1008.6 844.9');
    const g = svg.querySelector('g');
    expect(g?.getAttribute('fill')).toBe(EXPORT_INK);
    expect(g?.getAttribute('stroke')).toBe(EXPORT_INK);
    expect(svg.querySelectorAll('path')).toHaveLength(2);
    // Colors set in the TeX stay.
    expect(svg.querySelector('rect')?.getAttribute('fill')).toBe('red');
  });

  it('leaves the page copy alone', () => {
    const source = mathjaxSvg();
    svgFile(source, { width: 1, height: 1 }, 'px');
    expect(source.getAttribute('width')).toBe('2.282ex');
    expect(source.querySelector('g')?.getAttribute('fill')).toBe('currentColor');
  });

  it('rounds lengths to three decimals', () => {
    const svg = parse(svgFile(mathjaxSvg(), { width: 1 / 3, height: 2 }, 'px'));
    expect(svg.getAttribute('width')).toBe('0.333px');
    expect(svg.getAttribute('height')).toBe('2px');
  });

  it('sizes downloads from the viewBox and the size factor', () => {
    const svg = parse(svgDownload(mathjaxSvg()));
    expect(svg.getAttribute('width')).toBe('10.086pt');
    expect(svg.getAttribute('height')).toBe('8.449pt');
    const large = parse(svgDownload(mathjaxSvg(), 1.44));
    expect(large.getAttribute('width')).toBe('14.524pt');
    expect(pngDownloadSize(mathjaxSvg(), 1.44)).toEqual({ width: 61, height: 51 });
    expect(pngDownloadSize(mathjaxSvg('<svg></svg>'))).toBeNull();
  });
});
