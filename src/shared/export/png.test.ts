import { describe, expect, it } from 'vitest';
import { crc32 } from './crc32.ts';
import type { Drawing } from './drawing.ts';
import { canvasToPng, drawRaster, readPngInfo, setPngDpi } from './png.ts';

// A 3 x 2 RGBA PNG made with Python's zlib: signature, IHDR, IDAT, IEND.
const tiny = Uint8Array.from(
  '89504e470d0a1a0a0000000d49484452000000030000000208060000009d74661a0000000e49444154789c63604006ff9100004dcc0bf58a6d899c0000000049454e44ae426082'
    .match(/../g)
    ?.map((h) => parseInt(h, 16)) ?? [],
);

/** The chunk types in a PNG, in order. */
function chunkTypes(png: Uint8Array): string[] {
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const types: string[] = [];
  for (let at = 8; at + 12 <= png.length; at += 12 + dv.getUint32(at)) {
    types.push(String.fromCharCode(...png.subarray(at + 4, at + 8)));
  }
  return types;
}

describe('setPngDpi and readPngInfo', () => {
  it('reads the size of a PNG without pHYs', () => {
    expect(readPngInfo(tiny)).toEqual({ width: 3, height: 2, pixelsPerMetre: null, dpi: null });
  });

  it('adds a pHYs chunk right after IHDR', () => {
    const out = setPngDpi(tiny, 300);
    expect(out.length).toBe(tiny.length + 21);
    expect(chunkTypes(out)).toEqual(['IHDR', 'pHYs', 'IDAT', 'IEND']);
    expect([...out.subarray(0, 33)]).toEqual([...tiny.subarray(0, 33)]);
    expect([...out.subarray(54)]).toEqual([...tiny.subarray(33)]);
    const dv = new DataView(out.buffer);
    expect(dv.getUint32(33)).toBe(9);
    expect(dv.getUint32(41)).toBe(11811);
    expect(dv.getUint32(45)).toBe(11811);
    expect(out[49]).toBe(1);
    expect(dv.getUint32(50)).toBe(crc32(out.subarray(37, 50)));
    expect(readPngInfo(out)).toEqual({
      width: 3,
      height: 2,
      pixelsPerMetre: 11811,
      dpi: 11811 * 0.0254,
    });
  });

  it('rounds the resolution to whole pixels per metre', () => {
    expect(readPngInfo(setPngDpi(tiny, 96)).pixelsPerMetre).toBe(3780);
    expect(readPngInfo(setPngDpi(tiny, 600)).pixelsPerMetre).toBe(23622);
    expect(readPngInfo(setPngDpi(tiny, 1200)).pixelsPerMetre).toBe(47244);
  });

  it('replaces a pHYs chunk that is already there', () => {
    const twice = setPngDpi(setPngDpi(tiny, 300), 72);
    expect(twice.length).toBe(tiny.length + 21);
    expect(chunkTypes(twice)).toEqual(['IHDR', 'pHYs', 'IDAT', 'IEND']);
    expect(readPngInfo(twice).pixelsPerMetre).toBe(2835);
  });

  it('works on a view into a larger buffer', () => {
    const padded = new Uint8Array(tiny.length + 10);
    padded.set(tiny, 5);
    const view = padded.subarray(5, 5 + tiny.length);
    expect(readPngInfo(setPngDpi(view, 300)).pixelsPerMetre).toBe(11811);
  });

  it('refuses data that is not a PNG', () => {
    expect(() => setPngDpi(new Uint8Array(40), 300)).toThrow('Not a PNG file');
    expect(() => readPngInfo(tiny.subarray(0, 20))).toThrow('Not a PNG file');
  });
});

/** A canvas stand-in that records what is drawn. */
function fakeCanvas(blob: Blob | null = new Blob(['png'], { type: 'image/png' })) {
  const calls: unknown[][] = [];
  const ctx = {
    set fillStyle(v: string) {
      calls.push(['fillStyle', v]);
    },
    set font(v: string) {
      calls.push(['font', v]);
    },
    set textAlign(v: string) {
      calls.push(['textAlign', v]);
    },
    set textBaseline(v: string) {
      calls.push(['textBaseline', v]);
    },
    set strokeStyle(v: string) {
      calls.push(['strokeStyle', v]);
    },
    set lineWidth(v: number) {
      calls.push(['lineWidth', v]);
    },
    set lineCap(v: string) {
      calls.push(['lineCap', v]);
    },
    set lineJoin(v: string) {
      calls.push(['lineJoin', v]);
    },
    set miterLimit(v: number) {
      calls.push(['miterLimit', v]);
    },
    set lineDashOffset(v: number) {
      calls.push(['lineDashOffset', v]);
    },
    fillRect: (...a: number[]) => calls.push(['fillRect', ...a]),
    fillText: (...a: unknown[]) => calls.push(['fillText', ...a]),
    setLineDash: (a: number[]) => calls.push(['setLineDash', a]),
    beginPath: () => calls.push(['beginPath']),
    moveTo: (...a: number[]) => calls.push(['moveTo', ...a]),
    lineTo: (...a: number[]) => calls.push(['lineTo', ...a]),
    arc: (...a: unknown[]) => calls.push(['arc', ...a]),
    closePath: () => calls.push(['closePath']),
    stroke: () => calls.push(['stroke']),
    fill: () => calls.push(['fill']),
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ctx,
    toBlob: (done: (b: Blob | null) => void, type: string) => {
      calls.push(['toBlob', type]);
      done(blob);
    },
  };
  return { canvas: canvas as unknown as HTMLCanvasElement, calls };
}

describe('drawRaster', () => {
  const drawing: Drawing = {
    width: 10.5,
    height: 4.3,
    rects: [[1, 0.3, 2, 3.33]],
    texts: [{ s: '12', x: 5, y: 4, size: 1.5, anchor: 'middle' }],
    fg: '#000000',
    bg: '#ffeecc',
  };

  it('sizes the canvas, fills the background, rounds rectangle rows and draws text', () => {
    const { canvas, calls } = fakeCanvas();
    expect(drawRaster(drawing, { scale: 3, canvas })).toBe(canvas);
    expect([canvas.width, canvas.height]).toEqual([32, 13]);
    expect(calls).toEqual([
      ['fillStyle', '#ffeecc'],
      ['fillRect', 0, 0, 32, 13],
      ['fillStyle', '#000000'],
      ['fillRect', 3, 1, 6, 10],
      ['font', '4.5px Helvetica, Arial, sans-serif'],
      ['textAlign', 'center'],
      ['textBaseline', 'alphabetic'],
      ['fillText', '12', 15, 12],
    ]);
  });

  it('leaves a missing background transparent and maps anchors to alignments', () => {
    const { canvas, calls } = fakeCanvas();
    drawRaster(
      {
        ...drawing,
        bg: null,
        rects: [],
        texts: [
          { s: 'a', x: 0, y: 1, size: 1, anchor: 'start' },
          { s: 'b', x: 0, y: 1, size: 1, anchor: 'end' },
        ],
      },
      { scale: 1, canvas, fontFamily: 'serif' },
    );
    expect(calls.filter((c) => c[0] === 'fillRect')).toEqual([]);
    expect(calls.filter((c) => c[0] === 'textAlign')).toEqual([
      ['textAlign', 'left'],
      ['textAlign', 'right'],
    ]);
    expect(calls).toContainEqual(['font', '1px serif']);
  });
});

describe('drawRaster with groups', () => {
  const base: Drawing = { width: 10, height: 10, rects: [], fg: '#000000', bg: null };
  const strokeCalls = (d: Drawing, scale = 3) => {
    const { canvas, calls } = fakeCanvas();
    drawRaster(d, { scale, canvas });
    return calls.slice(1); // after the ink color for rectangles
  };

  it('snaps horizontal and vertical lines to pixel centers and butt ends to pixel edges', () => {
    expect(
      strokeCalls({
        ...base,
        groups: [
          {
            type: 'stroke',
            color: '#c8c8c8',
            width: 0.25,
            path: [
              ['M', 1.1, 2.2],
              ['L', 9, 2.2],
              ['M', 3.05, 0],
              ['L', 3.05, 10],
            ],
          },
        ],
      }),
    ).toEqual([
      ['strokeStyle', '#c8c8c8'],
      ['lineWidth', 1],
      ['lineCap', 'butt'],
      ['lineJoin', 'miter'],
      ['miterLimit', 4],
      ['setLineDash', []],
      ['lineDashOffset', 0],
      ['beginPath'],
      ['moveTo', 3, 6.5],
      ['lineTo', 27, 6.5],
      ['moveTo', 9.5, 0],
      ['lineTo', 9.5, 30],
      ['stroke'],
    ]);
  });

  it('rounds the width, snaps even widths to pixel edges and keeps edge lines inside', () => {
    const calls = strokeCalls({
      ...base,
      groups: [
        {
          type: 'stroke',
          color: '#000000',
          width: 0.6,
          cap: 'square',
          dash: [1, 0.5],
          path: [
            ['M', 1.1, 2.2],
            ['L', 9, 2.2],
          ],
        },
        {
          type: 'stroke',
          color: '#000000',
          width: 0.1,
          path: [
            ['M', 0, 0],
            ['L', 10, 0],
            ['M', 0, 10],
            ['L', 10, 10],
            ['M', 1, 1],
            ['L', 9, 1],
            ['L', 9, 9],
            ['L', 1, 9],
            ['Z'],
          ],
        },
      ],
    });
    expect(calls.slice(0, 13)).toEqual([
      ['strokeStyle', '#000000'],
      ['lineWidth', 2],
      ['lineCap', 'square'],
      ['lineJoin', 'miter'],
      ['miterLimit', 4],
      ['setLineDash', [3, 1.5]],
      ['lineDashOffset', 0],
      ['beginPath'],
      ['moveTo', 3, 7],
      ['lineTo', 27, 7],
      ['stroke'],
      ['strokeStyle', '#000000'],
      ['lineWidth', 1],
    ]);
    expect(calls.slice(18)).toEqual([
      ['beginPath'],
      ['moveTo', 0, 0.5],
      ['lineTo', 30, 0.5],
      ['moveTo', 0, 29.5],
      ['lineTo', 30, 29.5],
      ['moveTo', 3.5, 3.5],
      ['lineTo', 27.5, 3.5],
      ['lineTo', 27.5, 27.5],
      ['lineTo', 3.5, 27.5],
      ['closePath'],
      ['stroke'],
    ]);
  });

  it('draws slanted lines and arcs where they are, at least one pixel wide', () => {
    expect(
      strokeCalls({
        ...base,
        groups: [
          {
            type: 'stroke',
            color: '#ff0000',
            width: 0.5,
            join: 'round',
            path: [
              ['M', 1, 1],
              ['L', 2, 3],
              ['A', 5, 5, 2, 0, 90],
              ['A', 5, 5, 1, 90, 0],
            ],
          },
          {
            type: 'stroke',
            color: '#0000ff',
            width: 0,
            path: [
              ['M', 0, 0],
              ['L', 1, 1],
            ],
          },
        ],
      }),
    ).toEqual([
      ['strokeStyle', '#ff0000'],
      ['lineWidth', 1.5],
      ['lineCap', 'butt'],
      ['lineJoin', 'round'],
      ['miterLimit', 4],
      ['setLineDash', []],
      ['lineDashOffset', 0],
      ['beginPath'],
      ['moveTo', 3, 3],
      ['lineTo', 6, 9],
      ['lineTo', 21, 15],
      ['arc', 15, 15, 6, 0, Math.PI / 2, false],
      ['lineTo', 15, 18],
      ['arc', 15, 15, 3, Math.PI / 2, 0, true],
      ['stroke'],
      ['strokeStyle', '#0000ff'],
      ['lineWidth', 1],
      ['lineCap', 'butt'],
      ['lineJoin', 'miter'],
      ['miterLimit', 4],
      ['setLineDash', []],
      ['lineDashOffset', 0],
      ['beginPath'],
      ['moveTo', 0, 0],
      ['lineTo', 3, 3],
      ['stroke'],
    ]);
  });

  it('fills circles, skips empty groups and sets the ink color again for text', () => {
    expect(
      strokeCalls({
        ...base,
        groups: [
          {
            type: 'circles',
            color: '#336699',
            circles: [
              [2, 8, 0.5],
              [1, 1, 0],
            ],
          },
          { type: 'circles', color: '#ff0000', circles: [] },
          {
            type: 'stroke',
            color: '#ff0000',
            width: 1,
            path: [
              ['M', 1, 1],
              ['L', 1, 1],
            ],
          },
        ],
        texts: [{ s: 'a', x: 0, y: 1, size: 1, anchor: 'start' }],
      }),
    ).toEqual([
      ['fillStyle', '#336699'],
      ['beginPath'],
      ['moveTo', 7.5, 24],
      ['arc', 6, 24, 1.5, 0, 2 * Math.PI],
      ['fill'],
      ['fillStyle', '#000000'],
      ['font', '3px Helvetica, Arial, sans-serif'],
      ['textAlign', 'left'],
      ['textBaseline', 'alphabetic'],
      ['fillText', 'a', 0, 3],
    ]);
  });
});

describe('drawRaster with fill groups and dash offsets', () => {
  const base: Drawing = { width: 10, height: 10, rects: [], fg: '#000000', bg: null };

  it('rounds the corners of axis-aligned fills and fills other paths as they are', () => {
    const { canvas, calls } = fakeCanvas();
    drawRaster(
      {
        ...base,
        groups: [
          {
            type: 'fill',
            color: '#eeeeee',
            path: [
              ['M', 0.1, 0.1],
              ['L', 9.9, 0.1],
              ['L', 9.9, 1.55],
              ['L', 0.1, 1.55],
              ['M', 5, 5],
              ['L', 6, 6],
              ['A', 5, 5, 1, 45, 90],
              ['Z'],
            ],
          },
        ],
      },
      { scale: 3, canvas },
    );
    expect(calls.slice(1)).toEqual([
      ['fillStyle', '#eeeeee'],
      ['beginPath'],
      ['moveTo', 0, 0],
      ['lineTo', 30, 0],
      ['lineTo', 30, 5],
      ['lineTo', 0, 5],
      ['closePath'],
      ['moveTo', 15, 15],
      ['lineTo', 18, 18],
      [
        'lineTo',
        (5 + Math.cos((45 * Math.PI) / 180)) * 3,
        (5 + Math.sin((45 * Math.PI) / 180)) * 3,
      ],
      ['arc', 15, 15, 3, Math.PI / 4, Math.PI / 2, false],
      ['closePath'],
      ['fill'],
    ]);
  });

  it('scales the dash offset', () => {
    const { canvas, calls } = fakeCanvas();
    drawRaster(
      {
        ...base,
        groups: [
          {
            type: 'stroke',
            color: '#000000',
            width: 0.5,
            dash: [2, 1],
            dashOffset: 4,
            path: [
              ['M', 0, 5],
              ['L', 10, 5],
            ],
          },
        ],
      },
      { scale: 3, canvas },
    );
    expect(calls).toContainEqual(['setLineDash', [6, 3]]);
    expect(calls).toContainEqual(['lineDashOffset', 3]);
  });
});

describe('canvasToPng', () => {
  it('resolves with the PNG blob', async () => {
    const { canvas, calls } = fakeCanvas();
    expect(await (await canvasToPng(canvas)).text()).toBe('png');
    expect(calls).toEqual([['toBlob', 'image/png']]);
  });

  it('rejects when the browser cannot encode the canvas', async () => {
    const { canvas } = fakeCanvas(null);
    await expect(canvasToPng(canvas)).rejects.toThrow('PNG encoding failed');
  });
});
