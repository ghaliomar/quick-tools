// Text on the backgrounds that diff.css mixes from the tokens must reach 4.5:1 in both schemes.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrastRatio, hexToRgb } from '../../shared/color';
import { colorTokens, type ColorScheme, type ColorToken } from '../../ui/tokens';

const css = readFileSync(new URL('./diff.css', import.meta.url), 'utf8');

/** `--diff-name: color-mix(in srgb, var(--a) N%, var(--b))` declarations in diff.css. */
const mixes = new Map(
  [
    ...css.matchAll(
      /--(diff-[\w-]+):\s*color-mix\(in srgb, var\(--([\w-]+)\) (\d+)%, var\(--([\w-]+)\)\)/g,
    ),
  ].map(([, name, a, percent, b]) => [
    name as string,
    { a: a as ColorToken, share: Number(percent) / 100, b: b as ColorToken },
  ]),
);

function mixed(name: string, scheme: ColorScheme): string {
  const mix = mixes.get(name);
  if (!mix) throw new Error(`diff.css has no --${name}`);
  const a = hexToRgb(colorTokens[mix.a][scheme]);
  const b = hexToRgb(colorTokens[mix.b][scheme]);
  const channel = (i: number) =>
    Math.round((a[i] ?? 0) * mix.share + (b[i] ?? 0) * (1 - mix.share))
      .toString(16)
      .padStart(2, '0');
  return '#' + channel(0) + channel(1) + channel(2);
}

/** Text tokens and the mixed backgrounds they appear on. */
const pairs: [ColorToken, string][] = [
  ['fg', 'diff-del-bg'],
  ['fg', 'diff-add-bg'],
  ['fg', 'diff-del-mark'],
  ['fg', 'diff-add-mark'],
  ['fg', 'diff-flash'],
  ['muted', 'diff-del-bg'],
  ['muted', 'diff-add-bg'],
  ['muted', 'diff-empty'],
];

describe('diff colors', () => {
  for (const scheme of ['light', 'dark'] as const) {
    for (const [text, background] of pairs) {
      it(`${text} on ${background} (${scheme})`, () => {
        const ratio = contrastRatio(colorTokens[text][scheme], mixed(background, scheme));
        expect(ratio).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});
