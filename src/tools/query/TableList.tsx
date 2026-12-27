import type { TargetedKeyboardEvent } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { Button, CheckboxField, SelectField, TextField, type SelectOption } from '../../ui';
import type { CsvOptions, Delimiter, HeaderChoice } from './sql';

export interface TableEntry {
  /** Stays the same when the table is renamed. */
  id: number;
  name: string;
  kind: 'view' | 'table';
  columns: { name: string; type: string }[];
  rows: number | null;
  /** The opened file the table reads, if any. */
  file?: string;
  /** CSV settings, for tables that read a CSV file. */
  csv?: CsvOptions;
  /** Why the last change to the table's settings failed. */
  error?: string;
}

const DELIMITER_OPTIONS: readonly SelectOption<Delimiter>[] = [
  { value: 'auto', label: 'Detect' },
  { value: 'comma', label: 'Comma' },
  { value: 'semicolon', label: 'Semicolon' },
  { value: 'tab', label: 'Tab' },
  { value: 'pipe', label: 'Pipe' },
];

const HEADER_OPTIONS: readonly SelectOption<HeaderChoice>[] = [
  { value: 'auto', label: 'Detect' },
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
];

const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

interface TableItemProps {
  table: TableEntry;
  /** Checks a new name; returns why it cannot be used, or null. */
  check: (name: string) => string | null;
  onRename: (name: string) => Promise<string | null>;
  onCsv: (options: CsvOptions) => void;
  onRemove: () => void;
  disabled: boolean;
}

function TableItem({ table, check, onRename, onCsv, onRemove, disabled }: TableItemProps) {
  const [draft, setDraft] = useState(table.name);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setDraft(table.name);
    setError(null);
  }, [table.name]);

  const commit = async () => {
    const name = draft.trim();
    if (name === table.name) {
      setDraft(name);
      setError(null);
      return;
    }
    const problem = check(name);
    setError(problem ?? (await onRename(name)));
  };
  const onKeyDown = (event: TargetedKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') void commit();
    if (event.key === 'Escape') {
      setDraft(table.name);
      setError(null);
    }
  };

  const facts = [
    table.rows === null ? null : count(table.rows, 'row', 'rows'),
    count(table.columns.length, 'column', 'columns'),
    table.file ? `from ${table.file}` : table.kind === 'view' ? 'view' : 'table',
  ].filter(Boolean);

  return (
    <li class="query-table">
      <TextField
        label="Table name"
        value={draft}
        onInput={setDraft}
        onBlur={() => void commit()}
        onKeyDown={onKeyDown}
        error={error ?? undefined}
        hint={facts.join(' · ')}
        mono
        spellcheck={false}
        autoComplete="off"
        disabled={disabled}
      />
      <details class="query-columns">
        <summary>Columns</summary>
        <ul>
          {table.columns.map((c) => (
            <li key={c.name}>
              <span class="query-column-name">{c.name}</span>{' '}
              <span class="query-column-type">{c.type}</span>
            </li>
          ))}
        </ul>
      </details>
      {table.csv && (
        <details class="query-csv">
          <summary>CSV settings</summary>
          <div class="query-csv-fields">
            <SelectField
              label="Delimiter"
              value={table.csv.delimiter}
              options={DELIMITER_OPTIONS}
              onChange={(delimiter) => table.csv && onCsv({ ...table.csv, delimiter })}
              disabled={disabled}
            />
            <SelectField
              label="Header row"
              value={table.csv.header}
              options={HEADER_OPTIONS}
              onChange={(header) => table.csv && onCsv({ ...table.csv, header })}
              disabled={disabled}
            />
            <CheckboxField
              label="Read every column as text"
              checked={table.csv.allText}
              onChange={(allText) => table.csv && onCsv({ ...table.csv, allText })}
              disabled={disabled}
            />
          </div>
        </details>
      )}
      {table.error && (
        <p class="ui-error query-pre" role="alert">
          {table.error}
        </p>
      )}
      <div class="ui-actions">
        <Button variant="text" onClick={onRemove} disabled={disabled}>
          Remove {table.name}
        </Button>
      </div>
    </li>
  );
}

export interface TableListProps {
  tables: readonly TableEntry[];
  check: (current: string, name: string) => string | null;
  onRename: (from: string, to: string) => Promise<string | null>;
  onCsv: (name: string, options: CsvOptions) => void;
  onRemove: (name: string) => void;
  disabled: boolean;
}

export function TableList({ tables, check, onRename, onCsv, onRemove, disabled }: TableListProps) {
  if (tables.length === 0) return null;
  return (
    <ul class="query-tables" aria-label="Tables">
      {tables.map((t) => (
        <TableItem
          key={t.id}
          table={t}
          check={(name) => check(t.name, name)}
          onRename={(name) => onRename(t.name, name)}
          onCsv={(options) => onCsv(t.name, options)}
          onRemove={() => onRemove(t.name)}
          disabled={disabled}
        />
      ))}
    </ul>
  );
}
