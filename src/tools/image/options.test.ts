import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import factory from '@jsquash/jpeg/codec/enc/mozjpeg_enc.js';
import { describe, expect, it } from 'vitest';
import type { JpegEncoder } from './worker/codecs';
import { avifOptions, encodeOptions, jpegOptions, pngOptions, webpOptions } from './options';
import { defaultSettings } from './settings';

describe('encoder options', () => {
  it('sets the quality per format', () => {
    expect(jpegOptions(75)).toMatchObject({
      quality: 75,
      progressive: true,
      optimize_coding: true,
    });
    expect(webpOptions(80, false)).toMatchObject({ quality: 80, lossless: 0 });
    expect(webpOptions(80, true)).toMatchObject({ lossless: 1 });
    expect(avifOptions(55, 7)).toMatchObject({
      quality: 55,
      speed: 7,
      bitDepth: 8,
      lossless: false,
    });
    expect(pngOptions(3)).toEqual({ level: 3, interlace: false, optimiseAlpha: true });
  });

  it('follows the settings', () => {
    const s = {
      ...defaultSettings,
      jpegQuality: 62,
      webpQuality: 71,
      avifQuality: 33,
      avifSpeed: 9,
      pngLevel: 4,
    };
    expect(encodeOptions('jpeg', s)).toMatchObject({ format: 'jpeg', options: { quality: 62 } });
    expect(encodeOptions('webp', s)).toMatchObject({ format: 'webp', options: { quality: 71 } });
    expect(encodeOptions('avif', s)).toMatchObject({
      format: 'avif',
      options: { quality: 33, speed: 9 },
    });
    expect(encodeOptions('png', s)).toMatchObject({ format: 'png', options: { level: 4 } });
  });
});

describe('MozJPEG known answer', () => {
  it('encodes a 64 by 64 gradient at quality 75 to the recorded bytes', async () => {
    const wasm = readFileSync(
      join(import.meta.dirname, '../../../node_modules/@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm'),
    );
    const make = factory as unknown as (o: object) => Promise<JpegEncoder>;
    const encoder = await make({ noInitialRun: true, wasmBinary: wasm });
    const data = new Uint8ClampedArray(64 * 64 * 4);
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) data.set([x * 4, y * 4, 128, 255], (y * 64 + x) * 4);
    }
    const out = encoder.encode(data, 64, 64, jpegOptions(75));
    expect(out.length).toBe(558);
    expect(createHash('sha256').update(out).digest('hex')).toBe(
      '4ecee9e997639d6764b00b04f8fddc3dcdc8b8cf4cb1420af2e29b3eb6367865',
    );
  });
});
