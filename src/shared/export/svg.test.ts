import { describe, expect, it } from 'vitest';
import type { Drawing } from './drawing.ts';
import { escapeXml, svgBlob, svgDocument, svgMarkup } from './svg.ts';

const square: Drawing = {
  width: 3,
  height: 3,
  rects: [
    [0, 0, 2, 1],
    [1, 2, 1, 1],
  ],
  fg: '#000000',
  bg: '#ffffff',
};

describe('escapeXml', () => {
  it('escapes markup characters', () => {
    expect(escapeXml('a < b & "c" > d')).toBe('a &lt; b &amp; &quot;c&quot; &gt; d');
  });

  it('drops characters XML does not allow and keeps tabs and line breaks', () => {
    expect(escapeXml('a\u0000b\u0008c\u000bd\u001fe\ufffef\uffff')).toBe('abcdef');
    expect(escapeXml('a\tb\nc\rd')).toBe('a\tb\nc\rd');
  });
});

describe('svgMarkup', () => {
  it('writes the background, one path and no size by default', () => {
    expect(svgMarkup(square)).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 3">' +
        '<rect width="3" height="3" fill="#ffffff"/>' +
        '<path d="M0 0h2v1h-2zM1 2h1v1h-1z" fill="#000000" shape-rendering="crispEdges"/></svg>',
    );
  });

  it('leaves out the background when there is none', () => {
    expect(svgMarkup({ ...square, bg: null })).not.toContain('<rect');
  });

  it('puts crispEdges on the root and uses commas when asked, as the QR page does', () => {
    expect(
      svgMarkup(square, { width: '30', height: '30', crispEdges: 'svg', pathSeparator: ',' }),
    ).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 3" width="30" height="30" shape-rendering="crispEdges">' +
        '<rect width="3" height="3" fill="#ffffff"/><path d="M0,0h2v1h-2zM1,2h1v1h-1z" fill="#000000"/></svg>',
    );
  });

  it('adds an escaped accessible name and texts, as the barcode page does', () => {
    const svg = svgMarkup(
      {
        ...square,
        width: 10.123456,
        texts: [{ s: 'A<1>', x: 5.00001, y: 2.5, size: 1.25, anchor: 'middle' }],
      },
      { width: '3.3mm', height: '1mm', label: 'Code 128 barcode "A<1>"', fontFamily: 'serif' },
    );
    expect(svg).toContain(
      'viewBox="0 0 10.1235 3" width="3.3mm" height="1mm" role="img" aria-label="Code 128 barcode &quot;A&lt;1&gt;&quot;">',
    );
    expect(svg).toContain(
      '<text x="5" y="2.5" font-family="serif" font-size="1.25" text-anchor="middle" fill="#000000">A&lt;1&gt;</text></svg>',
    );
  });

  it('writes an empty path for a drawing without rectangles', () => {
    expect(svgMarkup({ ...square, rects: [], bg: null })).toContain('<path d="" fill="#000000"');
  });

  it('handles many rectangles', () => {
    const rects = Array.from(
      { length: 50_000 },
      (_, i) => [i % 200, Math.floor(i / 200), 1, 1] as const,
    );
    const svg = svgMarkup({ width: 200, height: 250, rects, fg: '#000000', bg: null });
    expect(svg.match(/z/g)).toHaveLength(50_000);
  });
});

describe('svgDocument and svgBlob', () => {
  it('add the XML declaration and a final newline', async () => {
    expect(svgDocument('<svg/>')).toBe('<?xml version="1.0" encoding="UTF-8"?>\n<svg/>\n');
    const blob = svgBlob('<svg/>');
    expect(blob.type).toBe('image/svg+xml');
    expect(await blob.text()).toBe(svgDocument('<svg/>'));
  });
});
