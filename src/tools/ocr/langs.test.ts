import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { langNames, langPath, langSource, langString, languages, megabytes } from './langs';

describe('languages', () => {
  it('maps codes to files on the site', () => {
    expect(langPath('eng')).toBe('ocr/lang/eng.traineddata.gz');
    expect(langPath('fra')).toBe('ocr/lang/fra.traineddata.gz');
    expect(langPath('ara')).toBe('ocr/lang/ara.traineddata.gz');
  });

  it('finds each language file in its package, with the size listed', async () => {
    const require = createRequire(import.meta.url);
    const { statSync } = await import('node:fs');
    for (const lang of languages) {
      const file = require.resolve(langSource(lang.code));
      expect(existsSync(file)).toBe(true);
      expect(statSync(file).size).toBe(lang.bytes);
    }
  });

  it('joins codes in a fixed order, each once', () => {
    expect(langString(['ara', 'eng'])).toBe('eng+ara');
    expect(langString(['fra', 'fra'])).toBe('fra');
    expect(langString([])).toBe('');
  });

  it('names languages for the status line', () => {
    expect(langNames(['eng'])).toBe('English');
    expect(langNames(['ara', 'eng'])).toBe('English and Arabic');
    expect(langNames(['ara', 'fra', 'eng'])).toBe('English, French and Arabic');
    expect(megabytes(2_952_873)).toBe('3.0 MB');
  });
});
