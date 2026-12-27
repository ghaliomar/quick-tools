// The output for each tab, with the note shown under it.

import { headRows, type TableModel } from './grid';
import { toCsv } from './output/csv';
import { toHtml } from './output/html';
import { toJson } from './output/json';
import { toLatex, type LatexStyle } from './output/latex';
import { toMarkdown } from './output/markdown';
import { toTsv } from './output/tsv';

export type OutputTab = 'latex' | 'md' | 'html' | 'csv' | 'tsv' | 'json';

export interface TabInfo {
  value: OutputTab;
  label: string;
  /** Extension of the downloaded file, `table.<ext>`. */
  ext: string;
  /** MIME type of the downloaded file. */
  type: string;
}

const LATEX_TAB: TabInfo = {
  value: 'latex',
  label: 'LaTeX',
  ext: 'tex',
  type: 'application/x-tex',
};

export const OUTPUT_TABS: readonly TabInfo[] = [
  LATEX_TAB,
  { value: 'md', label: 'Markdown', ext: 'md', type: 'text/markdown' },
  { value: 'html', label: 'HTML', ext: 'html', type: 'text/html' },
  { value: 'csv', label: 'CSV', ext: 'csv', type: 'text/csv' },
  { value: 'tsv', label: 'TSV', ext: 'tsv', type: 'text/tab-separated-values' },
  { value: 'json', label: 'JSON', ext: 'json', type: 'application/json' },
];

export function tabInfo(tab: OutputTab): TabInfo {
  return OUTPUT_TABS.find((t) => t.value === tab) ?? LATEX_TAB;
}

/** The LaTeX settings, under the names the saved state uses. */
export interface TexSettings {
  style: LatexStyle;
  escape: boolean;
  si: boolean;
  float: boolean;
  caption: string;
  label: string;
}

export const DEFAULT_TEX: TexSettings = {
  style: 'booktabs',
  escape: true,
  si: false,
  float: false,
  caption: '',
  label: '',
};

export interface Converted {
  /** The output exactly as Copy and Download give it (CSV keeps its CRLF line ends). */
  text: string;
  /** The note under the output; '' for none. */
  note: string;
}

export function convert(model: TableModel, tab: OutputTab, tex: TexSettings): Converted {
  if (tab === 'latex') {
    const r = toLatex(model, {
      style: tex.style,
      escape: tex.escape,
      siunitx: tex.si,
      float: tex.float,
      caption: tex.caption.trim(),
      label: tex.label.trim(),
    });
    const bits: string[] = [];
    if (r.text) {
      if (r.packages.length)
        bits.push(`Needs \\usepackage{${r.packages.join(', ')}} in the preamble.`);
      if (tex.si && !r.siCols.length)
        bits.push('No column holds only plain numbers (like 3.14 or -2), so none uses siunitx.');
    }
    return { text: r.text, note: bits.join(' ') };
  }
  if (tab === 'html') return { text: toHtml(model), note: '' };
  const notes: string[] = [];
  let text: string;
  if (tab === 'md') {
    text = toMarkdown(model);
    if (text && !model.header)
      notes.push('Markdown tables need a header row, so an empty one was added.');
  } else if (tab === 'csv') text = toCsv(model);
  else if (tab === 'tsv') text = toTsv(model);
  else {
    text = toJson(model);
    if (text)
      notes.push(
        model.header
          ? `One object per row, keyed by the header${headRows(model) > 1 ? ' rows' : ''}. Values are kept as text.`
          : 'One array per row. Values are kept as text. Tick “First row is a header” for objects keyed by column name.',
      );
  }
  if (text && model.merges.length) {
    notes.push(
      `${tabInfo(tab).label} can’t merge cells, so each merged cell’s text is in its top-left cell and the cells it covered are empty.`,
    );
  }
  return { text, note: notes.join(' ') };
}

/** The output box shows at most this many characters; Copy and Download give all of it. */
export const OUT_SHOW = 1000000;

/**
 * What the output box shows: the text, or for very long output its beginning and a line saying
 * where it was cut. Tens of megabytes of text take the browser many seconds to lay out.
 */
export function boxText(text: string): { shown: string; partial: boolean; note: string } {
  if (text.length <= OUT_SHOW) return { shown: text, partial: false, note: '' };
  const cut = text.lastIndexOf('\n', OUT_SHOW);
  const size = (text.length / 1e6).toFixed(1);
  return {
    shown:
      text.slice(0, cut > 0 ? cut + 1 : OUT_SHOW).replace(/\r\n/g, '\n') +
      `\n… output cut here: the full table is ${size} million characters. Use Copy or Download to get all of it.\n`,
    partial: true,
    note: `The output is ${size} million characters, so the box shows only its beginning. Copy and Download give all of it.`,
  };
}
