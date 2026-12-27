// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { readPaste } from './clipboard-html';
import { DEFAULT_TEX } from './convert';
import {
  cycleAlign,
  EXAMPLE,
  exampleSession,
  inputChanged,
  modelOf,
  newTable,
  parseSaved,
  savedCandidates,
  toSaved,
  update,
  validRich,
  type Session,
} from './state';

const MERGED_TEXT = 'A\tB\t\n\tx\ty\n';
const MERGED_HTML =
  '<table><tr><td rowspan="2">A</td><td colspan="2">B</td></tr><tr><td>x</td><td>y</td></tr></table>';
const LATEX =
  '\\begin{table}\\caption{Cap}\\label{tab:a}\\begin{tabular}{|l|l|}\\hline a & b \\\\ \\hline 1 & 2 \\\\ 3 & 4 \\\\ \\hline\\end{tabular}\\end{table}';

const loaded = (s: Session = exampleSession()) => update(s).session;
const info = (s: Session) =>
  update(s)
    .view.info.map((p) => p.text)
    .join(' · ');

/** A paste over the whole input, as the page handles it. */
function paste(s: Session, plain: string, html = '') {
  const decision = readPaste({ plain, html, whole: true, mode: s.mode });
  return update(inputChanged(s, decision.insert ?? plain, { ...decision, whole: true }));
}

describe('loading', () => {
  it('starts with the example and the default settings', () => {
    const { session, view } = update(exampleSession());
    expect(session.text).toBe(EXAMPLE);
    expect(view.info[0]?.text).toBe('Detected: Tab-separated · 5 rows × 4 columns');
    expect(session.tex).toEqual(DEFAULT_TEX);
  });

  it('reads the saved state of the page before the port and keeps the saved settings', () => {
    const s = parseSaved({
      text: LATEX,
      mode: 'auto',
      header: false,
      tab: 'json',
      override: ['c', 'x', null],
      signature: '',
      rich: null,
      tex: { style: 'booktabs', escape: false, si: true, float: false, caption: '', label: '' },
    });
    if (!s) throw new Error('not read');
    const { session } = update(s);
    // On a reload the saved settings win over what the LaTeX says.
    expect(session.header).toBe(false);
    expect(session.tex).toEqual({
      style: 'booktabs',
      escape: false,
      si: true,
      float: false,
      caption: '',
      label: '',
    });
    expect(session.tab).toBe('json');
  });

  it('falls back to defaults for odd values', () => {
    const s = parseSaved({
      text: 5,
      mode: 'x',
      tab: 'pdf',
      override: 'no',
      tex: { style: 'fancy' },
    });
    expect(s).toMatchObject({ text: '', mode: 'auto', tab: 'latex', override: [], header: true });
    expect(s?.tex.style).toBe('booktabs');
    expect(parseSaved(null)).toBeUndefined();
    expect(parseSaved('text')).toBeUndefined();
  });

  it('keeps a well formed saved pasted table only', () => {
    const rich = {
      rows: [
        ['a', 'b'],
        ['', 'c'],
      ],
      merges: [{ r: 0, c: 0, rs: 2, cs: 1 }],
      header: null,
      headCount: 0,
    };
    expect(validRich(rich)).toBe(true);
    expect(validRich({ ...rich, rows: [['a'], ['b', 'c']] })).toBe(false);
    expect(validRich({ ...rich, merges: [{ r: 1, c: 0, rs: 2, cs: 1 }] })).toBe(false);
    expect(validRich({ ...rich, headCount: 1.5 })).toBe(false);
    const s = parseSaved({ text: MERGED_TEXT, rich });
    if (!s) throw new Error('not read');
    expect(s.rich).toEqual({ ...rich, text: MERGED_TEXT });
    expect(info(s)).toBe('Pasted table (HTML) · 2 rows × 2 columns · 1 merged cell');
  });
});

describe('saved state', () => {
  it('has the same keys as before the port', () => {
    expect(Object.keys(toSaved(exampleSession()))).toEqual([
      'text',
      'mode',
      'header',
      'tab',
      'override',
      'signature',
      'rich',
      'tex',
    ]);
  });

  it('drops the pasted table, then the text, when storage is full', () => {
    const { session } = paste(loaded(), MERGED_TEXT, MERGED_HTML);
    const [full, noRich, settings] = savedCandidates(session);
    expect(full?.rich?.merges).toHaveLength(2);
    expect(noRich).toMatchObject({ rich: null, text: MERGED_TEXT });
    expect(settings).toMatchObject({ rich: null, text: '', signature: '' });
  });
});

describe('pasted tables with merged cells', () => {
  it('uses the merges while the text is unchanged and drops them on an edit', () => {
    let { session } = paste(loaded(), MERGED_TEXT, MERGED_HTML);
    expect(info(session)).toBe('Pasted table (HTML) · 2 rows × 3 columns · 2 merged cells');
    session = update(inputChanged(session, MERGED_TEXT + 'z', null)).session;
    expect(session.rich).toBeNull();
    expect(info(session)).toMatch(
      /merged cells of the pasted table were dropped because the text was edited/,
    );
    // The note stays until the next table arrives.
    session = update(newTable({ ...session, text: 'a,b' })).session;
    expect(info(session)).toBe('Detected: Comma-separated · 1 row × 2 columns');
  });

  it('reads the text as typed in another format, and the merges again in Auto-detect', () => {
    let { session } = paste(loaded(), MERGED_TEXT, MERGED_HTML);
    session = update({ ...session, mode: 'tab' }).session;
    expect(info(session)).toBe('Tab-separated · 2 rows × 3 columns');
    expect(session.rich).not.toBeNull();
    session = update({ ...session, mode: 'auto' }).session;
    expect(info(session)).toContain('2 merged cells');
  });

  it('shows a paste note until the text is edited', () => {
    const s = loaded();
    const decision = readPaste({ plain: 'other', html: MERGED_HTML, whole: true, mode: 'auto' });
    let next = update(inputChanged(s, 'other', { ...decision, whole: true })).session;
    expect(info(next)).toMatch(/did not match/);
    next = update(inputChanged(next, 'other!', null)).session;
    expect(info(next)).not.toMatch(/did not match/);
  });
});

describe('guesses from the input', () => {
  it('takes the header and LaTeX options when a table arrives', () => {
    const { session, view } = paste(loaded(), LATEX);
    expect(session.header).toBe(true);
    expect(session.tex).toMatchObject({
      style: 'grid',
      float: true,
      caption: 'Cap',
      label: 'tab:a',
    });
    expect(view.info.at(-1)?.text).toBe('LaTeX options, caption and label set from the input.');
  });

  it('updates only what an edit changes, and leaves choices made since alone', () => {
    let { session } = paste(loaded(), LATEX);
    session = { ...session, header: false, tex: { ...session.tex, style: 'booktabs' } };
    const edited = update(inputChanged(session, LATEX.replace('{Cap}', '{New}'), null));
    expect(edited.session.tex).toMatchObject({ style: 'booktabs', caption: 'New' });
    expect(edited.session.header).toBe(false);
    expect(edited.view.info.at(-1)?.text).toBe('LaTeX caption set from the input.');
  });

  it('takes the stated options again after the format is switched away and back', () => {
    let { session } = paste(loaded(), LATEX);
    session = update({
      ...session,
      header: false,
      tex: { ...session.tex, caption: 'Mine', si: true },
    }).session;
    session = update({ ...session, mode: 'tab' }).session;
    session = update({ ...session, mode: 'auto' }).session;
    // Switching back is like typing the LaTeX in again: what it states (the caption) is taken,
    // what it is silent about (siunitx) stays, and the header guess has not changed.
    expect(session.tex).toMatchObject({ style: 'grid', caption: 'Cap', si: true });
    expect(session.header).toBe(false);
  });

  it('does not apply guesses again while an edit breaks a row of the LaTeX', () => {
    let { session } = paste(loaded(), LATEX);
    session = update({
      ...session,
      header: false,
      tex: { ...session.tex, style: 'booktabs' },
    }).session;
    session = update(inputChanged(session, LATEX.replace('1 & 2', '1 2'), null)).session;
    session = update(inputChanged(session, LATEX, null)).session;
    expect(session.header).toBe(false);
    expect(session.tex.style).toBe('booktabs');
  });

  it('takes the stated options again when an edit removes the \\end and puts it back', () => {
    let { session } = paste(loaded(), LATEX);
    session = update({
      ...session,
      header: false,
      tex: { ...session.tex, style: 'booktabs' },
    }).session;
    // Without its \end the text is not LaTeX, so putting it back counts as new LaTeX.
    session = update(inputChanged(session, LATEX.replace('\\end{tabular}', ''), null)).session;
    session = update(inputChanged(session, LATEX, null)).session;
    expect(session.header).toBe(false);
    expect(session.tex.style).toBe('grid');
  });

  it('keeps the header for Markdown in Auto-detect', () => {
    let { session } = paste(loaded(), '| a |\n|---|\n| 1 |');
    session = update({ ...session, header: false }).session;
    expect(session.header).toBe(true);
    session = update({ ...session, mode: 'md', header: false }).session;
    expect(session.header).toBe(false);
  });
});

describe('info line', () => {
  it('reports short rows, other commands and single columns', () => {
    expect(info(paste(loaded(), 'a\tb\n1').session)).toContain(
      'Some rows were shorter, so empty cells were added.',
    );
    expect(
      info(
        paste(loaded(), '\\begin{tabular}{l} \\textbf{a} \\\\ \\emph{b} \\end{tabular}').session,
      ),
    ).toContain('Other LaTeX commands were kept as text: \\textbf, \\emph');
    expect(info(paste(loaded(), 'one\ntwo').session)).toContain('Only one column found.');
  });

  it('explains LaTeX input without a table and tables past the limits', () => {
    const latex = update({ ...loaded(), text: 'x', mode: 'latex' });
    expect(latex.view.info[0]?.text).toMatch(/^No LaTeX table found/);
    const big = update({ ...loaded(), text: 'a,'.repeat(16384) + 'a', mode: 'comma' });
    expect(big.view.result).toBeNull();
    expect(big.view.info).toEqual([
      {
        text: 'This table has 16,385 columns or more; the most this page handles is 16,384, as many as a spreadsheet.',
        warn: true,
      },
    ]);
  });
});

describe('alignment overrides', () => {
  it('cycles left, center, right and resets when the columns change', () => {
    expect(cycleAlign([], 2, 'l')).toEqual([null, null, 'c']);
    expect(cycleAlign(['c'], 0, 'c')).toEqual(['r']);
    expect(cycleAlign(['r'], 0, 'r')).toEqual(['l']);
    let s = loaded();
    s = { ...s, override: cycleAlign(s.override, 0, 'l') };
    expect(modelOf(s, update(s).view).override).toEqual(['c']);
    // Same first row: kept. A different table: reset.
    s = update(inputChanged(s, EXAMPLE + '\nx', null)).session;
    expect(s.override).toEqual(['c']);
    s = update(inputChanged(s, 'p\tq', null)).session;
    expect(s.override).toEqual([]);
  });
});
