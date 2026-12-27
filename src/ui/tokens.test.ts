/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  colorTokens,
  contrastRatio,
  controlPairs,
  fontTokens,
  luminance,
  textPairs,
  type ColorToken,
} from './tokens';

/** Custom properties declared in a block of CSS, as name to value. */
function declarations(block: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const match of block.matchAll(/--([\w-]+):\s*([^;]+);/g)) {
    result.set(match[1] ?? '', (match[2] ?? '').replace(/\s+/g, ' ').trim());
  }
  return result;
}

// Vitest replaces CSS imports with empty modules, so the file is read from disk.
const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');
const darkStart = css.indexOf('@media (prefers-color-scheme: dark)');
const light = declarations(css.slice(0, darkStart));
const dark = declarations(css.slice(darkStart));
const tokens = Object.keys(colorTokens) as ColorToken[];

describe('tokens.css', () => {
  it.each(tokens)('defines --%s with the values in tokens.ts', (token) => {
    expect(light.get(token)).toBe(colorTokens[token].light);
    expect(dark.get(token)).toBe(colorTokens[token].dark);
  });

  it('defines the font stacks in tokens.ts', () => {
    for (const [name, stack] of Object.entries(fontTokens)) {
      expect(light.get(`font-${name}`)).toBe(stack);
    }
  });

  it('only overrides color tokens in dark mode', () => {
    expect([...dark.keys()].sort()).toEqual([...tokens].sort());
  });
});

describe('contrast', () => {
  it('matches known WCAG values', () => {
    expect(luminance('#ffffff')).toBeCloseTo(1);
    expect(luminance('#000000')).toBe(0);
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });

  it('rejects colors that are not #rrggbb', () => {
    expect(() => luminance('#fff')).toThrow();
  });

  describe.each(['light', 'dark'] as const)('%s', (scheme) => {
    it.each(textPairs.map(([text, background]) => ({ text, background })))(
      '$text on $background reaches 4.5:1',
      ({ text, background }) => {
        const ratio = contrastRatio(colorTokens[text][scheme], colorTokens[background][scheme]);
        expect(ratio).toBeGreaterThanOrEqual(4.5);
      },
    );
  });

  describe.each(['light', 'dark'] as const)('%s controls', (scheme) => {
    it.each(controlPairs.map(([border, background]) => ({ border, background })))(
      '$border against $background reaches 3:1',
      ({ border, background }) => {
        const ratio = contrastRatio(colorTokens[border][scheme], colorTokens[background][scheme]);
        expect(ratio).toBeGreaterThanOrEqual(3);
      },
    );
  });
});
