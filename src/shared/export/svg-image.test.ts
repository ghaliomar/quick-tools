// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  EXPORT_INK,
  fitsCanvas,
  MAX_PNG_AREA,
  MAX_PNG_SIDE,
  svgFile,
  svgPng,
  viewBoxSize,
} from './svg-image.ts';

const SVG = `<svg style="max-width: 10px" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="x" viewBox="0 -5 20 10"><g fill="currentColor" data-node="a"><rect width="10" height="10" fill="red"></rect></g></svg>`;

function element(markup = SVG): Element {
  const holder = document.createElement('div');
  holder.innerHTML = markup;
  const svg = holder.firstElementChild;
  if (!svg) throw new Error('no svg');
  return svg;
}

function parse(file: string): Element {
  return new DOMParser().parseFromString(file.replace(/^<\?xml[^>]*>\s*/, ''), 'image/svg+xml')
    .documentElement;
}

describe('viewBoxSize', () => {
  it('reads width and height', () => {
    expect(viewBoxSize(element())).toEqual({ width: 20, height: 10 });
    expect(viewBoxSize(element('<svg viewBox="0,0,3,4"></svg>'))).toEqual({ width: 3, height: 4 });
    expect(viewBoxSize(element('<svg viewBox="0 0 -1 4"></svg>'))).toBeNull();
    expect(viewBoxSize(element('<svg viewBox="0 0 a 4"></svg>'))).toBeNull();
  });
});

describe('fitsCanvas', () => {
  it('checks the side and the area', () => {
    expect(fitsCanvas({ width: MAX_PNG_SIDE, height: 1 })).toBe(true);
    expect(fitsCanvas({ width: 1, height: MAX_PNG_SIDE + 1 })).toBe(false);
    expect(fitsCanvas({ width: 4096, height: 4096 })).toBe(true);
    expect(fitsCanvas({ width: 4096, height: 4097 })).toBe(false);
    expect(MAX_PNG_AREA).toBe(4096 * 4096);
  });
});

describe('svgFile', () => {
  it('drops page attributes and sets the size', () => {
    const file = svgFile(element(), { width: 15, height: 7.5 }, 'px');
    const svg = parse(file);
    expect(svg.getAttribute('width')).toBe('15px');
    expect(svg.getAttribute('height')).toBe('7.5px');
    expect(file).not.toMatch(/style=|role=|aria-label=|data-/);
    expect(svg.querySelector('g')?.getAttribute('fill')).toBe(EXPORT_INK);
    expect(svg.querySelector('rect')?.getAttribute('fill')).toBe('red');
  });

  it('takes another ink', () => {
    const svg = parse(svgFile(element(), { width: 1, height: 1 }, 'pt', '#123456'));
    expect(svg.querySelector('g')?.getAttribute('fill')).toBe('#123456');
    expect(svg.getAttribute('width')).toBe('1pt');
  });
});

describe('svgPng', () => {
  it('refuses sizes larger than a canvas', async () => {
    await expect(svgPng(element(), { width: 5000, height: 5000 }, { dpi: 96 })).rejects.toThrow(
      /too large/,
    );
  });
});
