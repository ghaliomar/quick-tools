import { memo } from 'preact/compat';
import { aligns, siFormat } from './columns';
import { headRows, spanGrid, type Align, type TableModel } from './grid';

/** The preview shows at most this many body rows and columns; the output has them all. */
export const PREVIEW_ROWS = 200;
export const PREVIEW_COLS = 200;

const ICON: Record<Align, string> = {
  l: 'M2 3h12M2 6.5h8M2 10h12M2 13.5h8',
  c: 'M2 3h12M4 6.5h8M2 10h12M4 13.5h8',
  r: 'M2 3h12M6 6.5h8M2 10h12M6 13.5h8',
};
const ALIGN_NAME: Record<Align, string> = { l: 'left', c: 'center', r: 'right' };
const TEXT_ALIGN: Record<Align, 'left' | 'center' | 'right'> = {
  l: 'left',
  c: 'center',
  r: 'right',
};

export interface PreviewProps {
  model: TableModel;
  /** Mark the columns the LaTeX output writes as siunitx S columns. */
  showSi: boolean;
  onAlign: (column: number, current: Align) => void;
}

/** "3 more rows and 2 more columns not shown…", or null when everything is shown. */
export function hiddenNote(hiddenRows: number, hiddenCols: number): string | null {
  if (hiddenRows <= 0 && hiddenCols <= 0) return null;
  const parts = [
    hiddenRows > 0 ? `${hiddenRows} more rows` : '',
    hiddenCols > 0 ? `${hiddenCols} more columns` : '',
  ].filter(Boolean);
  const all =
    hiddenRows > 0 && hiddenCols > 0
      ? 'all of them'
      : hiddenRows > 0
        ? 'every row'
        : 'every column';
  return `${parts.join(' and ')} not shown in the preview. The output includes ${all}.`;
}

/**
 * The parsed table, merged cells included, with a button above each column for its alignment.
 * Memoized: typing changes only the text, so the preview renders again only when the input is
 * read again or a setting it shows changes.
 */
export const Preview = memo(function Preview({ model, showSi, onAlign }: PreviewProps) {
  if (!model.rows.length) {
    return (
      <p class="table-preview-empty">
        The parsed table shows up here. The buttons above each column change its alignment.
      </p>
    );
  }
  const al = aligns(model);
  const cols = Math.min(al.length, PREVIEW_COLS);
  const shownAligns = al.slice(0, cols);
  const si = showSi ? shownAligns.map((_, c) => siFormat(model, c)) : [];
  const hr = headRows(model);
  const sg = spanGrid(model);
  const shown = model.rows.slice(0, PREVIEW_ROWS + hr);
  const head: preact.JSX.Element[] = [];
  const body: preact.JSX.Element[] = [];
  shown.forEach((r, i) => {
    const isHead = i < hr;
    const cells: preact.JSX.Element[] = [];
    r.slice(0, cols).forEach((s, c) => {
      const e = sg[i]?.[c];
      if (e?.cov) return;
      const m = e?.a;
      const a = isHead && m && m.cs > 1 ? 'c' : (al[c] ?? 'l');
      const props = {
        key: c,
        class: m ? 'table-merged' : undefined,
        style: { textAlign: TEXT_ALIGN[a] },
        colSpan: m && m.cs > 1 ? Math.min(m.cs, cols - c) : undefined,
        rowSpan: m && m.rs > 1 ? Math.min(m.rs, shown.length - i) : undefined,
      };
      cells.push(
        isHead ? (
          <th {...props} scope={m && m.cs > 1 ? 'colgroup' : 'col'}>
            {s}
          </th>
        ) : (
          <td {...props}>{s}</td>
        ),
      );
    });
    (isHead ? head : body).push(
      <tr key={i} class={isHead ? 'table-head-row' : undefined}>
        {cells}
      </tr>,
    );
  });
  const more = hiddenNote(model.rows.length - shown.length, al.length - cols);
  return (
    <>
      <div class="table-preview-scroll">
        <table class="table-preview">
          <thead>
            {/* The alignment buttons sit in a presentational row, so screen readers do not take
                them for column headings. */}
            <tr class="table-align-row" role="presentation">
              {shownAligns.map((a, c) => {
                const label =
                  `Column ${c + 1} is ${ALIGN_NAME[a]}-aligned. Click to change.` +
                  (si[c]
                    ? ' In LaTeX it is an siunitx S column, aligned on the decimal point.'
                    : '');
                return (
                  <td key={c} role="presentation" style={{ textAlign: TEXT_ALIGN[a] }}>
                    <button
                      type="button"
                      class={si[c] ? 'table-align table-align-si' : 'table-align'}
                      data-col={c}
                      title={label}
                      aria-label={label}
                      onClick={() => onAlign(c, a)}
                    >
                      <svg
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.6"
                        aria-hidden="true"
                      >
                        <path d={ICON[a]} />
                      </svg>
                      {si[c] ? 'S' : null}
                    </button>
                  </td>
                );
              })}
            </tr>
            {head}
          </thead>
          <tbody>{body}</tbody>
        </table>
      </div>
      {more && <p class="table-preview-more">{more}</p>}
    </>
  );
});
