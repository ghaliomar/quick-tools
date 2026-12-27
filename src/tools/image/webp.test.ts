import { describe, expect, it } from 'vitest';
import { fixture } from '../../../tests/fixtures/image/files.ts';
import { inspect, webpChunks } from './containers';
import { firstWebpFrame } from './webp';

function riff(chunks: [string, Uint8Array][]): Uint8Array {
  const parts = chunks.map(([type, data]) => {
    const out = new Uint8Array(8 + data.length + (data.length & 1));
    for (let i = 0; i < 4; i++) out[i] = type.charCodeAt(i);
    new DataView(out.buffer).setUint32(4, data.length, true);
    out.set(data, 8);
    return out;
  });
  const length = parts.reduce((n, p) => n + p.length, 4);
  const out = new Uint8Array(8 + length);
  out.set([0x52, 0x49, 0x46, 0x46]);
  new DataView(out.buffer).setUint32(4, length, true);
  out.set([0x57, 0x45, 0x42, 0x50], 8);
  let pos = 12;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

describe('firstWebpFrame', () => {
  const still = fixture('meta.webp');
  const vp8 = webpChunks(still).find((c) => c.type === 'VP8 ');
  if (!vp8) throw new Error('no VP8 chunk');
  const vp8Chunk = still.subarray(vp8.start, vp8.end);

  function animated(alpha: boolean): Uint8Array {
    const header = new Uint8Array(16);
    header.set([95, 0, 0, 63, 0, 0], 6);
    const alph = alpha
      ? riff([['ALPH', new Uint8Array([0, 1, 2])]]).subarray(12)
      : new Uint8Array(0);
    const frame = new Uint8Array(16 + alph.length + vp8Chunk.length);
    frame.set(header);
    frame.set(alph, 16);
    frame.set(vp8Chunk, 16 + alph.length);
    const vp8x = new Uint8Array(10);
    vp8x[0] = 0x02 | (alpha ? 0x10 : 0);
    vp8x.set([95, 0, 0, 63, 0, 0], 4);
    return riff([
      ['VP8X', vp8x],
      ['ANIM', new Uint8Array(6)],
      ['ANMF', frame],
      ['ANMF', frame],
    ]);
  }

  it('makes a simple WebP from the first frame', () => {
    const input = animated(false);
    expect(inspect(input).animated).toBe(true);
    const out = firstWebpFrame(input);
    expect(webpChunks(out).map((c) => c.type)).toEqual(['VP8 ']);
    expect(inspect(out)).toMatchObject({ width: 96, height: 64, animated: false });
  });

  it('adds a VP8X header when the frame has alpha', () => {
    const out = firstWebpFrame(animated(true));
    expect(webpChunks(out).map((c) => c.type)).toEqual(['VP8X', 'ALPH', 'VP8 ']);
    expect(inspect(out)).toMatchObject({ width: 96, height: 64, animated: false });
  });

  it('returns a still file as it is', () => {
    expect(firstWebpFrame(still)).toBe(still);
  });
});
