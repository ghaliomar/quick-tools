import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The committed DuckDB extensions are the official files listed in extensions/SOURCES.md.

const folder = join(import.meta.dirname, 'extensions');
const sha256 = (name: string) =>
  createHash('sha256')
    .update(readFileSync(join(folder, name)))
    .digest('hex');

describe('DuckDB extensions', () => {
  it('match the SHA-256 values in SOURCES.md', () => {
    const sources = readFileSync(join(folder, 'SOURCES.md'), 'utf8');
    for (const [name, hash] of [
      [
        'json.duckdb_extension.wasm',
        'b997276c8e15cc3ebdeda340d73d15dc1c4f4755ad281280451cb0a2f79302e9',
      ],
      [
        'parquet.duckdb_extension.wasm',
        '22765c8f7dc741cda2b571a66ac7bb355295d7d69a6c37e5315b265672984f55',
      ],
    ] as const) {
      expect(sha256(name)).toBe(hash);
      expect(sources).toContain(
        `| \`${name}\` | <https://extensions.duckdb.org/v1.4.3/wasm_eh/${name}> | \`${hash}\` |`,
      );
    }
  });
});
