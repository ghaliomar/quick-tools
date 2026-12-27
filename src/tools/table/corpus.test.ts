// @vitest-environment happy-dom
// The port against the differential corpus recorded from the page before the port by
// tests/golden/table-corpus.ts, and the clipboard pairs copied in Chromium.
import { describe, expect, it } from 'vitest';
import { readGoldenJson } from '../../../tests/golden/files.ts';
import type { PasteCase, TextCase } from '../../../tests/golden/table-corpus.ts';
import { readPaste, sameContent, htmlTableCells, fromCells } from './clipboard-html';
import type { TableModel } from './grid';
import { toCsv } from './output/csv';
import { toHtml } from './output/html';
import { toJson } from './output/json';
import { toLatex } from './output/latex';
import { toMarkdown } from './output/markdown';
import { toTsv } from './output/tsv';
import { parse } from './parse';

interface TextRecord extends TextCase {
  parse: Record<string, unknown>;
  outputs?: Record<string, unknown>;
}
interface PasteRecord extends PasteCase {
  decision: { note: string; rich: unknown; insert: string | null };
}

const text = readGoldenJson<{ cases: TextRecord[] }>('table-corpus/text.json').cases;
const paste = readGoldenJson<{ cases: PasteRecord[] }>('table-corpus/paste.json').cases;
const chrome = readGoldenJson<{
  copies: { name: string; source: string; text: string; html: string }[];
}>('table-corpus/chrome-copies.json').copies;

/** The note codes the corpus records for the old page's messages. */
function noteCode(note: string): string {
  if (!note) return '';
  if (note.startsWith('The HTML table on the clipboard was not used. '))
    return 'too-big: ' + note.slice('The HTML table on the clipboard was not used. '.length);
  if (note.startsWith('The pasted table had merged cells')) return 'partial';
  if (note.startsWith('Merged cells are only read in Auto-detect')) return 'mode';
  if (note.includes('did not match')) return 'mismatch';
  // Refusals the old page did not explain: it said nothing.
  if (/^The clipboard held /.test(note)) return '';
  return 'unknown: ' + note;
}

describe('text corpus', () => {
  it('has the recorded number of cases', () => {
    expect(text.length).toBe(300);
  });

  text.forEach((c, i) => {
    it(`${i} ${c.kind} (${c.mode})`, () => {
      let result;
      try {
        result = parse(c.text, c.mode);
      } catch (e) {
        expect({ error: (e as Error).message }).toEqual(c.parse);
        return;
      }
      const { latex, ...rest } = result;
      expect({
        rows: rest.rows,
        merges: rest.merges,
        aligns: rest.aligns.map((a) => a ?? null),
        header: rest.header,
        headCount: rest.headCount,
        format: rest.format,
        ragged: rest.ragged,
        ...(latex && rest.rows.length
          ? {
              latex: {
                env: latex.env,
                style: latex.style,
                siunitx: latex.siunitx,
                float: latex.float,
                caption: latex.caption,
                label: latex.label,
                macros: latex.macros,
              },
            }
          : {}),
      }).toEqual(c.parse);
      if (!c.outputs) return;
      const model: TableModel = {
        rows: rest.rows,
        merges: rest.merges,
        aligns: rest.aligns,
        header: c.header,
        headCount: rest.headCount,
        override: c.override,
      };
      expect({
        latex: toLatex(model),
        latexVariant: toLatex(model, c.latexOptions),
        md: toMarkdown(model),
        html: toHtml(model),
        csv: toCsv(model),
        tsv: toTsv(model),
        json: toJson(model),
      }).toEqual(c.outputs);
    });
  });
});

describe('paste corpus', () => {
  paste.forEach((c) => {
    it(c.name, () => {
      const d = readPaste(c);
      expect({
        note: noteCode(d.note),
        rich: d.rich && {
          rows: d.rich.rows,
          merges: d.rich.merges,
          header: d.rich.header,
          headCount: d.rich.headCount,
        },
        insert: d.insert,
      }).toEqual(c.decision);
    });
  });
});

describe('tables copied in Chromium', () => {
  it('were all recorded', () => {
    expect(chrome.map((c) => c.name)).toEqual([
      'web-blocks',
      'caption',
      'section-end',
      'hidden-row',
      'empty-lead',
      'rowspan-zero',
      'merged-scores',
      'lists-and-pre',
    ]);
  });

  const byName = (name: string) => {
    const c = chrome.find((x) => x.name === name);
    if (!c) throw new Error(name);
    return c;
  };

  it('match their own text when the table has merged cells', () => {
    for (const name of [
      'web-blocks',
      'caption',
      'empty-lead',
      'rowspan-zero',
      'merged-scores',
      'lists-and-pre',
    ]) {
      const c = byName(name);
      const cells = htmlTableCells(c.html);
      if (!cells) throw new Error(`no table in ${name}`);
      const grid = fromCells(cells);
      expect(grid.merges.length, name).toBeGreaterThan(0);
      expect(sameContent(grid, c.text, cells.caption), name).toBe(true);
      expect(
        readPaste({ plain: c.text, html: c.html, whole: true, mode: 'auto' }).rich,
        name,
      ).not.toBeNull();
    }
  });

  it('keep the merged cells of the web page table', () => {
    const c = byName('merged-scores');
    const d = readPaste({ plain: c.text, html: c.html, whole: true, mode: 'auto' });
    expect(d.rich?.rows).toEqual([
      ['Name', 'Scores', ''],
      ['', 'Test 1', 'Test 2'],
      ['Ada', '90', '95'],
      ['Alan', '85', '88'],
    ]);
    expect(d.rich?.headCount).toBe(2);
  });

  it('refuse a rowspan over a hidden row', () => {
    const c = byName('hidden-row');
    expect(readPaste({ plain: c.text, html: c.html, whole: true, mode: 'auto' }).note).toMatch(
      /did not match/,
    );
  });

  it('read a rowspan that ends at its section as no merge', () => {
    const c = byName('section-end');
    expect(readPaste({ plain: c.text, html: c.html, whole: true, mode: 'auto' })).toEqual({
      note: '',
      rich: null,
      insert: null,
    });
  });
});
