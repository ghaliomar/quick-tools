// The first frame of an animated WebP, as a still WebP the decoder can read.

import { webpChunks } from './containers';

function chunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(8 + data.length + (data.length & 1));
  for (let i = 0; i < 4; i++) out[i] = type.charCodeAt(i);
  new DataView(out.buffer).setUint32(4, data.length, true);
  out.set(data, 8);
  return out;
}

function riff(chunks: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const length = chunks.reduce((n, c) => n + c.length, 4);
  const out = new Uint8Array(8 + length);
  out.set([0x52, 0x49, 0x46, 0x46], 0);
  new DataView(out.buffer).setUint32(4, length, true);
  out.set([0x57, 0x45, 0x42, 0x50], 8);
  let pos = 12;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

/**
 * A still WebP holding the first frame of an animation, at the frame's own size. Returns the
 * input when it is not animated.
 */
export function firstWebpFrame(bytes: Uint8Array): Uint8Array {
  const frame = webpChunks(bytes).find((c) => c.type === 'ANMF');
  if (!frame) return bytes;
  const payload = bytes.subarray(frame.data, frame.data + frame.length);
  const width = 1 + ((payload[6] ?? 0) | ((payload[7] ?? 0) << 8) | ((payload[8] ?? 0) << 16));
  const height = 1 + ((payload[9] ?? 0) | ((payload[10] ?? 0) << 8) | ((payload[11] ?? 0) << 16));
  // Wrap the frame's chunks in a file of their own, after a 12-byte RIFF header.
  const inner = new Uint8Array(12 + payload.length - 16);
  inner.set(payload.subarray(16), 12);
  new DataView(inner.buffer).setUint32(4, inner.length - 8, true);
  const parts = webpChunks(inner).map((c) => inner.subarray(c.start, c.end));
  const alpha = webpChunks(inner).some((c) => c.type === 'ALPH');
  if (!alpha) return riff(parts);
  const vp8x = new Uint8Array(10);
  vp8x[0] = 0x10;
  const view = new DataView(vp8x.buffer);
  view.setUint32(4, (width - 1) & 0xffffff, true);
  view.setUint16(7, (height - 1) & 0xffff, true);
  vp8x[9] = ((height - 1) >> 16) & 0xff;
  return riff([chunk('VP8X', vp8x), ...parts]);
}
