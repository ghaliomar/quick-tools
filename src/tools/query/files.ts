// What kind of file was opened, from its name and type.
import { extension } from '../../shared/files';

export type FileKind = 'csv' | 'json' | 'ndjson' | 'parquet' | 'xlsx';

export const QUERY_ACCEPT = [
  '.csv',
  '.tsv',
  '.txt',
  '.json',
  '.ndjson',
  '.jsonl',
  '.parquet',
  '.xlsx',
  'text/csv',
  'text/tab-separated-values',
  'application/json',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];

export const CONVERT_ACCEPT = [
  '.json',
  '.yaml',
  '.yml',
  '.toml',
  '.txt',
  'application/json',
  'application/yaml',
  'application/toml',
  'text/yaml',
  'text/plain',
];

const BY_EXTENSION: Record<string, FileKind> = {
  csv: 'csv',
  tsv: 'csv',
  txt: 'csv',
  json: 'json',
  ndjson: 'ndjson',
  jsonl: 'ndjson',
  parquet: 'parquet',
  xlsx: 'xlsx',
};

const BY_TYPE: Record<string, FileKind> = {
  'text/csv': 'csv',
  'text/tab-separated-values': 'csv',
  'application/json': 'json',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
};

/** How to read a file, or a message saying why it cannot be read. */
export function fileKind(file: Pick<File, 'name' | 'type'>): FileKind | { refused: string } {
  const ext = extension(file.name);
  const kind = BY_EXTENSION[ext] ?? BY_TYPE[file.type];
  if (kind) return kind;
  if (ext === 'xls' || ext === 'ods' || ext === 'xlsm' || ext === 'xlsb' || ext === 'numbers')
    return { refused: `${file.name}: .${ext} files can’t be read here. Save it as .xlsx or CSV.` };
  return {
    refused: `${file.name}: not a CSV, TSV, JSON, NDJSON, Parquet or Excel (.xlsx) file.`,
  };
}
