// Compares the port with what the legacy page produced for every text pair recorded in
// tests/golden/diff/: the patch text and both views' rows, and the page text that stayed.
import { describe, expect, it } from 'vitest';
import { diffCases, diffFacts, type DiffRecord } from '../../../tests/golden/diff.ts';
import { readGolden, readGoldenJson, viaJson } from '../../../tests/golden/files.ts';
import { compare, makePatch, type CompareOptions } from './compare';
import { patchFileName, patchNames } from './names';
import { sideBySideRows, unifiedRows } from './rows';
import { describe as summarize, summaryText } from './summary';
import { splitLines } from './text';

const contexts = { '3': 3, '10': 10, '25': 25, all: Infinity } as const;

/** Fold ids are the port's own; the legacy rows have none. */
function withoutIds<T extends { kind: string }>(rows: T[]) {
  return rows.map((r) =>
    r.kind === 'fold' ? { kind: 'fold', hidden: (r as T & { hidden: number }).hidden } : r,
  );
}

describe('golden files', () => {
  it('cover every case', () => {
    expect(diffCases.length).toBeGreaterThan(20);
  });

  for (const c of diffCases) {
    it(c.id, () => {
      const record = readGoldenJson<DiffRecord>(`diff/${c.id}.json`);
      const o = c.options ?? {};
      const options: CompareOptions = {
        ignoreWhitespace: !!o.ignoreWhitespace,
        ignoreCase: !!o.ignoreCase,
        ignoreBlankLines: !!o.ignoreBlankLines,
        inline: o.inline ?? 'words',
      };
      // A file keeps its exact text; typed text has LF line breaks, which these cases already use.
      const a = c.a.text;
      const b = c.b.text;
      const model = compare(a, b, options);
      if ('timedOut' in model) throw new Error('timed out');
      const input = {
        model,
        linesA: splitLines(a).lines,
        linesB: splitLines(b).lines,
        context: contexts[o.context ?? '3'],
        expanded: new Set<string>(),
      };
      const names = patchNames(c.a.file ?? '', c.b.file ?? '');
      const patch = model.identical ? null : makePatch(a, b, names.a, names.b);

      const expected = diffFacts(
        record,
        record.patch === null ? null : readGolden(`diff/${c.id}.patch`),
      );
      const actual = diffFacts(
        {
          sideBySide: withoutIds(sideBySideRows(input)),
          unified: withoutIds(unifiedRows(input)),
        } as Pick<DiffRecord, 'sideBySide' | 'unified'>,
        patch,
      );
      expect(viaJson(actual)).toEqual(expected);

      // Page text the port keeps: the summary, the note and the patch file name.
      const { summary, note } = summarize(model);
      expect(summaryText(summary)).toBe(record.summary);
      expect(note).toBe(record.note);
      if (record.patch !== null) {
        expect(patchFileName(c.a.file ?? '', c.b.file ?? '')).toBe(record.patch);
      }
    });
  }
});
