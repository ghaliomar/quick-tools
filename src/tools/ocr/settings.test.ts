import { describe, expect, it } from 'vitest';
import { defaultSettings, parseSettings, psmFor, STORAGE_KEY } from './settings';

describe('settings', () => {
  it('is saved under quick-tools:ocr', () => {
    expect(STORAGE_KEY).toBe('quick-tools:ocr');
  });

  it('maps layouts to page segmentation modes', () => {
    expect(psmFor('auto')).toBe('3');
    expect(psmFor('column')).toBe('4');
    expect(psmFor('block')).toBe('6');
    expect(psmFor('line')).toBe('7');
    expect(psmFor('sparse')).toBe('11');
  });

  it('reads saved settings and falls back one value at a time', () => {
    expect(parseSettings(null)).toBeUndefined();
    expect(parseSettings('x')).toBeUndefined();
    expect(parseSettings({})).toEqual(defaultSettings);
    expect(
      parseSettings({
        langs: ['ara', 'eng', 'ara'],
        layout: 'line',
        autoRotate: false,
        skipText: true,
      }),
    ).toEqual({ langs: ['ara', 'eng'], layout: 'line', autoRotate: false, skipText: true });
    expect(parseSettings({ langs: ['deu', 3], layout: 'grid', autoRotate: 'yes' })).toEqual(
      defaultSettings,
    );
  });
});
