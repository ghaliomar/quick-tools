import { memo } from 'preact/compat';
import type { Pieces } from './compare';
import { plural } from './summary';
import type { LineCell, SideBySideRow, UnifiedRow, View } from './rows';

export type TableData =
  { view: 'sbs'; rows: SideBySideRow[] } | { view: 'uni'; rows: UnifiedRow[] };

/** `onExpand` gets the fold's id and its row index, where the first revealed row will be. */
export type DiffTableProps = TableData & { onExpand: (id: string, index: number) => void };

type Mark = 'del' | 'add';

function Text({ text, pieces }: { text: string; pieces?: Pieces | undefined }) {
  if (!pieces) return <>{text}</>;
  return (
    <>
      {pieces.map(([piece, highlighted], i) =>
        highlighted ? <mark key={i}>{piece}</mark> : piece,
      )}
    </>
  );
}

function Num({ line, mark }: { line: number | null; mark?: Mark | 'empty' | undefined }) {
  return <td class={mark ? `diff-num diff-${mark}` : 'diff-num'}>{line ?? ''}</td>;
}

function Txt({ cell, mark }: { cell: { text: string; pieces?: Pieces } | null; mark?: Mark }) {
  if (!cell) return <td class="diff-txt diff-empty" />;
  return (
    <td class={mark ? `diff-txt diff-${mark}` : 'diff-txt'}>
      <Text text={cell.text} pieces={cell.pieces} />
    </td>
  );
}

function FoldRow({
  hidden,
  id,
  index,
  span,
  onExpand,
}: {
  hidden: number;
  id: string;
  index: number;
  span: number;
  onExpand: DiffTableProps['onExpand'];
}) {
  return (
    <tr class="diff-fold">
      <td colSpan={span}>
        <button type="button" onClick={() => onExpand(id, index)}>
          ⋯ Show {plural(hidden, 'unchanged line', 'unchanged lines')}
        </button>
      </td>
    </tr>
  );
}

function SideCells({ cell, mark }: { cell: LineCell | null; mark: Mark | undefined }) {
  if (!cell) {
    return (
      <>
        <Num line={null} mark="empty" />
        <Txt cell={null} />
      </>
    );
  }
  return (
    <>
      <Num line={cell.line} mark={mark} />
      <Txt cell={cell} mark={mark} />
    </>
  );
}

const headers: Record<View, string[]> = {
  sbs: ['Original line', 'Original', 'Changed line', 'Changed'],
  uni: ['Original line', 'Changed line', 'Text'],
};

/** The result: a table of lines, with changed lines marked and long unchanged stretches folded. */
function Table(props: DiffTableProps) {
  const { view, onExpand } = props;
  const span = headers[view].length;
  return (
    <table class={`diff-table diff-${view}`}>
      <colgroup>
        {view === 'sbs' ? (
          <>
            <col class="diff-col-num" />
            <col />
            <col class="diff-col-num" />
            <col />
          </>
        ) : (
          <>
            <col class="diff-col-num" />
            <col class="diff-col-num" />
            <col />
          </>
        )}
      </colgroup>
      <thead class="diff-head">
        <tr>
          {headers[view].map((h) => (
            <th key={h} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {props.view === 'sbs'
          ? props.rows.map((r, i) => {
              if (r.kind === 'fold')
                return <FoldRow key={r.id} {...r} index={i} span={span} onExpand={onExpand} />;
              const changed = r.kind === 'chg';
              return (
                <tr key={i} data-change={r.change}>
                  <SideCells cell={r.a} mark={changed ? 'del' : undefined} />
                  <SideCells cell={r.b} mark={changed ? 'add' : undefined} />
                </tr>
              );
            })
          : props.rows.map((r, i) => {
              if (r.kind === 'fold')
                return <FoldRow key={r.id} {...r} index={i} span={span} onExpand={onExpand} />;
              const mark = r.kind === 'del' || r.kind === 'add' ? r.kind : undefined;
              return (
                <tr key={i} data-change={r.change}>
                  <Num line={r.a} mark={mark} />
                  <Num line={r.b} mark={mark} />
                  <Txt cell={r} mark={mark} />
                </tr>
              );
            })}
      </tbody>
    </table>
  );
}

/** Memoized, so the table is not redrawn while typing until a new comparison arrives. */
export const DiffTable = memo(Table);
