// @vitest-environment happy-dom
// The port against the outputs the page before the port recorded in tests/golden/table/. Each
// case goes through the same steps the page took: the example on load, then a paste over the
// whole input, the format and header settings, each output tab and the LaTeX variants.
import { describe, expect, it } from 'vitest';
import { listGolden, readGolden, readGoldenJson } from '../../../tests/golden/files.ts';
import {
  tableCases,
  tableFacts,
  tableTabs,
  type LatexOptions,
  type TableCase,
  type TablePageRecord,
} from '../../../tests/golden/table.ts';
import { readPaste } from './clipboard-html';
import { convert, type TexSettings } from './convert';
import { exampleSession, inputChanged, modelOf, update, type Session, type View } from './state';

/** The text a textarea holds after `text` is put in it: line ends become LF. */
const inTextarea = (text: string) => text.replace(/\r\n?/g, '\n');

function run(c: TableCase) {
  let { session, view } = update(exampleSession());
  const step = (s: Session) => ({ session, view } = update(s));
  if (c.paste) {
    const plain = c.paste.text;
    const decision = readPaste({
      plain,
      html: c.paste.html ?? '',
      whole: true,
      mode: session.mode,
    });
    const text = decision.insert ?? inTextarea(plain);
    step(inputChanged(session, text, { ...decision, whole: true }));
  }
  if (c.mode && c.mode !== session.mode) step({ ...session, mode: c.mode, pasteNote: '' });
  if (c.header !== undefined && c.header !== session.header) step({ ...session, header: c.header });
  return { session, view: view as View };
}

const asOptions = (t: TexSettings): Required<LatexOptions> => ({
  style: t.style,
  escape: t.escape,
  siunitx: t.si,
  float: t.float,
  caption: t.caption,
  label: t.label,
});

/** The settings after a variant's changes, made the way the recording made them. */
function withVariant(base: TexSettings, v: LatexOptions): TexSettings {
  const t = { ...base };
  if (v.style !== undefined) t.style = v.style;
  if (v.escape !== undefined) t.escape = v.escape;
  if (v.siunitx !== undefined) t.si = v.siunitx;
  if (v.float !== undefined) t.float = v.float;
  // The caption and label boxes can only be typed in while "Table float" is on.
  if (t.float && v.caption !== undefined) t.caption = v.caption;
  if (t.float && v.label !== undefined) t.label = v.label;
  return t;
}

describe('Table Converter matches the golden files', () => {
  it('covers every recorded case', () => {
    const dirs = new Set(listGolden('table').map((p) => p.split('/')[1]));
    expect([...dirs].sort()).toEqual(tableCases.map((c) => c.id).sort());
  });

  for (const c of tableCases) {
    it(c.id, () => {
      const dir = `table/${c.id}`;
      const { session, view } = run(c);
      const model = modelOf(session, view);
      for (const { tab, ext } of tableTabs) {
        expect(convert(model, tab, session.tex).text, `${dir}/table.${ext}`).toBe(
          readGolden(`${dir}/table.${ext}`),
        );
      }
      for (const [name, v] of Object.entries(c.latexVariants ?? {})) {
        expect(convert(model, 'latex', withVariant(session.tex, v)).text, name).toBe(
          readGolden(`${dir}/table-${name}.tex`),
        );
      }
      const record = readGoldenJson<TablePageRecord>(`${dir}/page.json`);
      expect(tableFacts({ header: session.header, latex: asOptions(session.tex) })).toEqual(
        tableFacts(record),
      );
    });
  }
});
