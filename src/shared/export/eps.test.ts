import { describe, expect, it } from 'vitest';
import type { Drawing } from './drawing.ts';
import { drawingEps, epsBlob, epsGroupOps } from './eps.ts';

const drawing: Drawing = {
  width: 4,
  height: 2,
  rects: [[1, 0.5, 2, 1]],
  fg: '#336699',
  bg: '#ffffff',
};

describe('drawingEps', () => {
  it('writes the header, background and rectangles with y flipped', () => {
    expect(drawingEps(drawing, { creator: 'test', scale: 10.05 })).toBe(
      '%!PS-Adobe-3.0 EPSF-3.0\n%%Creator: test\n%%BoundingBox: 0 0 41 21\n' +
        '%%HiResBoundingBox: 0 0 40.2 20.1\n%%LanguageLevel: 2\n%%EndComments\n' +
        'gsave\n10.05 10.05 scale\n1 1 1 setrgbcolor\n0 0 4 2 rectfill\n' +
        '0.2 0.4 0.6 setrgbcolor\n1 0.5 2 1 rectfill\ngrestore\nshowpage\n%%EOF\n',
    );
  });

  it('takes a bounding box size and leaves out a missing background', () => {
    const eps = drawingEps(
      { ...drawing, bg: null },
      {
        creator: 'test',
        scale: 1,
        pageWidth: 144,
        pageHeight: 72.5,
      },
    );
    expect(eps).toContain('%%BoundingBox: 0 0 144 73\n%%HiResBoundingBox: 0 0 144 72.5\n');
    expect(eps).not.toContain('1 1 1 setrgbcolor');
  });

  it('sets text in Helvetica, shifted by its anchor, and declares the font', () => {
    const eps = drawingEps(
      {
        ...drawing,
        rects: [],
        texts: [
          { s: 'a(b)', x: 1, y: 1.5, size: 0.75, anchor: 'start' },
          { s: 'm', x: 2, y: 1.5, size: 0.75, anchor: 'middle' },
          { s: 'é', x: 3, y: 1.5, size: 0.75, anchor: 'end' },
        ],
      },
      { creator: 'test', scale: 1 },
    );
    expect(eps).toContain('%%LanguageLevel: 2\n%%DocumentNeededResources: font Helvetica\n');
    expect(eps).toContain(
      '/Helvetica findfont 0.75 scalefont setfont\n1 0.5 moveto (a\\(b\\)) show\n',
    );
    expect(eps).toContain('2 0.5 moveto (m) dup stringwidth pop 2 div neg 0 rmoveto show\n');
    expect(eps).toContain('3 0.5 moveto (?) dup stringwidth pop neg 0 rmoveto show\n');
  });

  it('strokes each group with all its settings, arcs as curves, and fills circles', () => {
    const eps = drawingEps(
      {
        ...drawing,
        bg: null,
        rects: [],
        groups: [
          {
            type: 'stroke',
            color: '#c8c8c8',
            width: 0.25,
            path: [
              ['M', 1, 0.5],
              ['L', 3, 0.5],
            ],
          },
          {
            type: 'stroke',
            color: '#ff0000',
            width: 0.05,
            dash: [0.5, 0.25, 0.1],
            cap: 'square',
            join: 'round',
            path: [['A', 2, 1, 0.5, 180, 270], ['Z']],
          },
          { type: 'circles', color: '#000000', circles: [[1, 1, 0.25]] },
        ],
      },
      { creator: 'test', scale: 2 },
    );
    expect(eps).toBe(
      '%!PS-Adobe-3.0 EPSF-3.0\n%%Creator: test\n%%BoundingBox: 0 0 8 4\n' +
        '%%HiResBoundingBox: 0 0 8 4\n%%LanguageLevel: 2\n%%EndComments\n' +
        'gsave\n2 2 scale\n' +
        '0.7843 0.7843 0.7843 setrgbcolor 0.25 setlinewidth 0 setlinecap 0 setlinejoin' +
        ' 4 setmiterlimit [] 0 setdash\nnewpath\n1 1.5 moveto\n3 1.5 lineto\nstroke\n' +
        '1 0 0 setrgbcolor 0.05 setlinewidth 2 setlinecap 1 setlinejoin' +
        ' 4 setmiterlimit [0.5 0.25 0.1 0.5 0.25 0.1] 0 setdash\nnewpath\n' +
        '1.5 1 moveto\n1.5 1.2761 1.7239 1.5 2 1.5 curveto\nclosepath\nstroke\n' +
        '0 0 0 setrgbcolor\nnewpath\n1.25 1 moveto\n' +
        '1.25 0.8619 1.1381 0.75 1 0.75 curveto\n' +
        '0.8619 0.75 0.75 0.8619 0.75 1 curveto\n' +
        '0.75 1.1381 0.8619 1.25 1 1.25 curveto\n' +
        '1.1381 1.25 1.25 1.1381 1.25 1 curveto\n' +
        'closepath\nfill\ngrestore\nshowpage\n%%EOF\n',
    );
  });

  it('sets the ink color again before text that follows groups', () => {
    const eps = drawingEps(
      {
        ...drawing,
        rects: [],
        groups: [{ type: 'circles', color: '#ff0000', circles: [[1, 1, 0.25]] }],
        texts: [{ s: 'x', x: 1, y: 1.5, size: 0.75, anchor: 'start' }],
      },
      { creator: 'test', scale: 1 },
    );
    expect(eps).toContain(
      'fill\n0.2 0.4 0.6 setrgbcolor\n/Helvetica findfont 0.75 scalefont setfont\n',
    );
    expect(eps).not.toContain('rectfill\n0.2 0.4 0.6');
    expect(epsGroupOps({ type: 'circles', color: '#000000', circles: [[0, 0, 0]] }, 1)).toBe('');
  });

  it('fills paths and writes the dash offset', () => {
    expect(
      epsGroupOps(
        {
          type: 'fill',
          color: '#eeeeee',
          path: [['M', 0, 0], ['L', 4, 0], ['L', 4, 0.5], ['L', 0, 0.5], ['Z']],
        },
        2,
      ),
    ).toBe(
      '0.9333 0.9333 0.9333 setrgbcolor\nnewpath\n0 2 moveto\n4 2 lineto\n4 1.5 lineto\n0 1.5 lineto\nclosepath\nfill\n',
    );
    expect(
      epsGroupOps(
        {
          type: 'stroke',
          color: '#000000',
          width: 0.1,
          dash: [0.5],
          dashOffset: 0.75,
          path: [
            ['M', 0, 1],
            ['L', 4, 1],
          ],
        },
        2,
      ),
    ).toBe(
      '0 0 0 setrgbcolor 0.1 setlinewidth 0 setlinecap 0 setlinejoin 4 setmiterlimit [0.5 0.5] 0.75 setdash\n' +
        'newpath\n0 1 moveto\n4 1 lineto\nstroke\n',
    );
    expect(() =>
      epsGroupOps(
        {
          type: 'stroke',
          color: '#000000',
          width: 0,
          dash: [1],
          path: [
            ['M', 0, 0],
            ['L', 1, 0],
          ],
        },
        1,
      ),
    ).toThrow('hairline');
  });

  it('becomes a blob with the PostScript type', () => {
    expect(epsBlob('x').type).toBe('application/postscript');
  });
});
