// What the page keeps in localStorage under `quick-tools:query`: the SQL text and the Convert
// settings. Never file contents, converted text or results.
import type { DataFormat, FromFormat } from './convert';

export const STORAGE_TOOL = 'query';

export type Tab = 'query' | 'convert';

export interface Saved {
  tab: Tab;
  sql: string;
  from: FromFormat;
  to: DataFormat;
}

export const DEFAULT_SAVED: Saved = { tab: 'query', sql: '', from: 'auto', to: 'yaml' };

const FROM: readonly FromFormat[] = ['auto', 'json', 'yaml', 'toml'];
const TO: readonly DataFormat[] = ['json', 'yaml', 'toml'];

/** The saved state from a stored value; anything unexpected falls back to the default. */
export function parseSaved(value: unknown): Saved | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const v = value as Record<string, unknown>;
  return {
    tab: v.tab === 'convert' ? 'convert' : 'query',
    sql: typeof v.sql === 'string' ? v.sql : '',
    from: FROM.includes(v.from as FromFormat) ? (v.from as FromFormat) : DEFAULT_SAVED.from,
    to: TO.includes(v.to as DataFormat) ? (v.to as DataFormat) : DEFAULT_SAVED.to,
  };
}
