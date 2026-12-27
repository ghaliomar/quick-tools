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
    fillRect: (...a: number[]) => calls.push(['fillRect', ...a]),
    fillText: (...a: unknown[]) => calls.push(['fillText', ...a]),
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
