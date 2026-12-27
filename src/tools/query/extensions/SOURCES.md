# DuckDB extensions

The json and parquet readers are DuckDB extensions, not part of the `eh` WebAssembly module in
`@duckdb/duckdb-wasm` 1.32.0. These files are DuckDB's own signed builds for DuckDB 1.4.3
(`wasm_eh`), copied unchanged. The page serves them from the site and loads them by URL before
it locks DuckDB's settings. `extensions.test.ts` checks their SHA-256 values.

| File | Downloaded from | SHA-256 |
| --- | --- | --- |
| `json.duckdb_extension.wasm` | <https://extensions.duckdb.org/v1.4.3/wasm_eh/json.duckdb_extension.wasm> | `b997276c8e15cc3ebdeda340d73d15dc1c4f4755ad281280451cb0a2f79302e9` |
| `parquet.duckdb_extension.wasm` | <https://extensions.duckdb.org/v1.4.3/wasm_eh/parquet.duckdb_extension.wasm> | `22765c8f7dc741cda2b571a66ac7bb355295d7d69a6c37e5315b265672984f55` |

To update them with `@duckdb/duckdb-wasm`, download both files for the DuckDB version it is
built on, replace these, and update the table and the test.
