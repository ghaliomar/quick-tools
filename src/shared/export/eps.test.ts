import { describe, expect, it } from 'vitest';
import type { Drawing } from './drawing.ts';
import { drawingEps, epsBlob } from './eps.ts';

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

  it('becomes a blob with the PostScript type', () => {
    expect(epsBlob('x').type).toBe('application/postscript');
  });
});
