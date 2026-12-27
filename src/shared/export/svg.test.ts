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

/** Two stroke groups, a hairline arc and a circle group, without rectangles. */
const groups: Drawing = {
  width: 10,
  height: 10,
  rects: [],
  fg: '#000000',
  bg: null,
  groups: [
    {
      type: 'stroke',
      color: '#c8c8c8',
      width: 0.25,
      path: [
        ['M', 1, 2],
        ['L', 9, 2],
        ['M', 3, 0],
        ['L', 3, 10],
      ],
    },
    {
      type: 'stroke',
      color: '#ff0000',
      width: 0.5,
      dash: [1, 0.5],
      cap: 'round',
      join: 'bevel',
      path: [['M', 1, 1], ['L', 4, 5], ['L', 7, 1], ['Z']],
    },
    { type: 'stroke', color: '#0000ff', width: 0, path: [['A', 5, 5, 2, 0, 90]] },
    {
      type: 'circles',
      color: '#336699',
      circles: [
        [2, 8, 0.5],
        [3, 8, 0],
      ],
    },
  ],
};

describe('svgMarkup with groups', () => {
  it('writes a path per stroke group and circles per circle group, in order', () => {
    expect(svgMarkup(groups)).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
        '<path d="M1 2H9M3 0V10" fill="none" stroke="#c8c8c8" stroke-width="0.25"/>' +
        '<path d="M1 1L4 5L7 1z" fill="none" stroke="#ff0000" stroke-width="0.5"' +
        ' stroke-dasharray="1 0.5" stroke-linecap="round" stroke-linejoin="bevel"/>' +
        '<path d="M7 5A2 2 0 0 1 5 7" fill="none" stroke="#0000ff" stroke-width="1"' +
        ' vector-effect="non-scaling-stroke"/>' +
        '<g fill="#336699"><circle cx="2" cy="8" r="0.5"/></g></svg>',
    );
  });

  it('splits arcs into parts of at most 180 degrees and keeps their direction', () => {
    const svg = svgMarkup({
      ...groups,
      groups: [
        {
          type: 'stroke',
          color: '#000000',
          width: 1,
          path: [
            ['A', 2, 2, 1, 0, 360],
            ['A', 2, 2, 1.5, 90, -200],
          ],
        },
      ],
    });
    expect(svg).toContain(
      '<path d="M3 2A1 1 0 0 1 1 2A1 1 0 0 1 3 2' +
        'L2 3.5A1.5 1.5 0 0 0 2.8604 0.7713A1.5 1.5 0 0 0 0.5905 2.513"',
    );
  });

  it('keeps the rectangles, then the groups, then the text', () => {
    const svg = svgMarkup(
      {
        ...groups,
        rects: [[0, 0, 1, 1]],
        texts: [{ s: 'x', x: 1, y: 9, size: 1, anchor: 'start' }],
      },
      { pathSeparator: ',' },
    );
    expect(svg).toMatch(
      /^<svg[^>]*><path d="M0,0h1v1h-1z" fill="#000000" shape-rendering="crispEdges"\/>/,
    );
    expect(svg).toContain('<path d="M1,2H9M3,0V10"');
    expect(svg.indexOf('<g fill')).toBeLessThan(svg.indexOf('<text'));
  });

  it('writes nothing for groups that draw nothing', () => {
    expect(
      svgMarkup({
        ...groups,
        groups: [
          {
            type: 'stroke',
            color: '#000000',
            width: 1,
            path: [
              ['M', 1, 1],
              ['L', 1, 1],
            ],
          },
          { type: 'circles', color: '#000000', circles: [[1, 1, 0]] },
        ],
      }),
    ).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>');
  });
});

describe('svgMarkup with fill groups and dash offsets', () => {
  it('writes a filled path and a dash offset', () => {
    expect(
      svgMarkup({
        ...groups,
        groups: [
          {
            type: 'fill',
            color: '#eeeeee',
            path: [
              ['M', 0, 0],
              ['L', 10, 0],
              ['L', 10, 1.5],
              ['L', 0, 1.5],
              ['Z'],
              ['M', 6, 5],
              ['A', 5, 5, 1, 0, 360],
            ],
          },
          {
            type: 'stroke',
            color: '#000000',
            width: 0.25,
            dash: [1, 0.5],
            dashOffset: -0.25,
            path: [
              ['M', 0, 5],
              ['L', 10, 5],
            ],
          },
          { type: 'fill', color: '#000000', path: [['M', 1, 1]] },
        ],
      }),
    ).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
        '<path d="M0 0H10V1.5H0zM6 5A1 1 0 0 1 4 5A1 1 0 0 1 6 5" fill="#eeeeee"/>' +
        '<path d="M0 5H10" fill="none" stroke="#000000" stroke-width="0.25"' +
        ' stroke-dasharray="1 0.5" stroke-dashoffset="1.25"/></svg>',
    );
  });

  it('refuses a dashed hairline', () => {
    expect(() =>
      svgMarkup({
        ...groups,
        groups: [
          {
            type: 'stroke',
            color: '#000000',
            width: 0,
            dash: [1, 1],
            path: [
              ['M', 0, 0],
              ['L', 1, 0],
            ],
          },
        ],
      }),
    ).toThrow(RangeError);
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
