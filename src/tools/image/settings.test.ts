import { describe, expect, it } from 'vitest';
import { canStrip, defaultSettings, outputFormatFor, parseSettings, STORAGE_KEY } from './settings';

describe('settings', () => {
  it('are saved under quick-tools:image', () => {
    expect(STORAGE_KEY).toBe('quick-tools:image');
  });

  it('reads saved settings back', () => {
    const saved = {
      ...defaultSettings,
      format: 'avif',
      avifQuality: 40,
      avifSpeed: 4,
      resize: 'fit',
      width: 2000,
      height: null,
      enlarge: true,
    };
    expect(parseSettings(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  });

  it('falls back to the default for each bad value', () => {
    expect(
      parseSettings({
        format: 'gif',
        jpegQuality: 101,
        webpQuality: 50.5,
        webpLossless: 'yes',
        avifSpeed: -1,
        pngLevel: 7,
        resize: 'stretch',
        width: 0,
        height: 40000,
        percent: 0,
        stripOnly: 1,
      }),
    ).toEqual(defaultSettings);
  });

  it('rejects values that are not objects', () => {
    expect(parseSettings(null)).toBeUndefined();
    expect(parseSettings('jpeg')).toBeUndefined();
    expect(parseSettings([1, 2])).toBeUndefined();
  });
});

describe('outputFormatFor', () => {
  it('keeps the input format for "same", except HEIC, which becomes JPEG', () => {
    expect(outputFormatFor('png', 'same')).toBe('png');
    expect(outputFormatFor('avif', 'same')).toBe('avif');
    expect(outputFormatFor('heic', 'same')).toBe('jpeg');
    expect(outputFormatFor('heic', 'webp')).toBe('webp');
  });

  it('removes metadata without re-encoding only from JPEG, PNG and WebP', () => {
    expect(['jpeg', 'png', 'webp', 'avif', 'heic'].map((f) => canStrip(f as 'jpeg'))).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
  });
});
