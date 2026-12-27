import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ResultColumn } from './format';

export interface ResultTableProps {
  columns: readonly ResultColumn[];
  rows: readonly (readonly (string | null)[])[];
}

/** Rows drawn above and below the visible ones. */
const OVERSCAN = 12;
/** Left and right padding of a cell plus its border, in pixels (`.query-result td`). */
const CELL_PADDING = 21;
/** Row height in rem; `.query-result td` has the same height. */
const ROW_REM = 2;

/** Column widths in characters, from the name, the type and the longest value (capped). */
function widths(columns: readonly ResultColumn[], rows: ResultTableProps['rows']): number[] {
  return columns.map((col, c) => {
    let w = Math.max(col.name.length, col.type.length, 4);
    for (const row of rows) {
      const len = (row[c] ?? 'NULL').length;
      if (len > w) w = len;
      if (w >= 40) break;
    }
    // A little room for letters wider than the monospace ones, such as 東京.
    return Math.min(w, 40) + 1;
  });
}

/** The rows of a result, drawn only where they are scrolled into view. */
export function ResultTable({ columns, rows }: ResultTableProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(448);
  const [rowPx, setRowPx] = useState(32);
  const frame = useRef(0);
  const colWidths = useMemo(() => widths(columns, rows), [columns, rows]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = 0;
    setTop(0);
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    setRowPx(rem * ROW_REM);
    setHeight(el.clientHeight || 448);
  }, [rows]);

  const onScroll = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const el = scroller.current;
      if (!el) return;
      setTop(el.scrollTop);
      setHeight(el.clientHeight);
    });
  };

  const first = Math.max(0, Math.floor(top / rowPx) - OVERSCAN);
  const last = Math.min(rows.length, Math.ceil((top + height) / rowPx) + OVERSCAN);
  const shown = rows.slice(first, last);
  const span = columns.length || 1;

  return (
    <div
      class="query-result-scroll"
      ref={scroller}
      onScroll={onScroll}
      tabIndex={0}
      role="region"
      aria-label="Result rows"
    >
      <table
        class="query-result"
        aria-rowcount={rows.length + 1}
        aria-colcount={columns.length}
        style={{
          width: `calc(${colWidths.reduce((a, b) => a + b, 0)}ch + ${colWidths.length * CELL_PADDING}px)`,
        }}
      >
        <colgroup>
          {colWidths.map((w, i) => (
            <col key={i} style={{ width: `calc(${w}ch + ${CELL_PADDING}px)` }} />
          ))}
        </colgroup>
        <thead>
          <tr aria-rowindex={1}>
            {columns.map((col, i) => (
              <th key={i} scope="col" class={col.numeric ? 'query-num' : undefined}>
                <span class="query-col-name">{col.name}</span>
                <span class="query-col-type">{col.type}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {first > 0 && (
            <tr class="query-spacer" aria-hidden="true">
              <td colSpan={span} style={{ height: `${first * rowPx}px` }} />
            </tr>
          )}
          {shown.map((row, i) => (
            <tr key={first + i} aria-rowindex={first + i + 2}>
              {columns.map((col, c) => {
                const value = row[c] ?? null;
                if (value === null)
                  return (
                    <td key={c} class="query-null">
                      NULL
                    </td>
                  );
                return (
                  <td
                    key={c}
                    class={col.numeric ? 'query-num' : undefined}
                    title={value.length > 38 ? value : undefined}
                  >
                    {value}
                  </td>
                );
              })}
            </tr>
          ))}
          {last < rows.length && (
            <tr class="query-spacer" aria-hidden="true">
              <td colSpan={span} style={{ height: `${(rows.length - last) * rowPx}px` }} />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
