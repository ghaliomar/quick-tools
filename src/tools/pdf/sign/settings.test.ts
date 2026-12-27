import { describe, expect, it } from 'vitest';
import { defaultStyle, fontFamily, parseStyle } from './settings';

describe('saved style', () => {
  it('reads saved values and falls back for the rest', () => {
    expect(parseStyle({ font: 'caveat', ink: '#1d3d9e' })).toEqual({
      font: 'caveat',
      ink: '#1d3d9e',
    });
    // The legacy page saved system font families, which are not bundled.
    expect(parseStyle({ font: '"Snell Roundhand"', ink: '#ff0000' })).toEqual(defaultStyle);
    expect(parseStyle(null)).toBeUndefined();
  });
  it('gives a CSS family', () => {
    expect(fontFamily('great-vibes')).toBe('"Great Vibes"');
    expect(fontFamily('unknown')).toBe('"Dancing Script"');
  });
});
