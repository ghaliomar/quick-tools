// Limits and settings shared by the page, the DuckDB module and the tests in Node, kept apart so
// they can be read without loading DuckDB.

/** Rows of a result kept for the table on the page. */
export const SHOWN_ROWS = 1000;

/** DuckDB's memory limit, under the 4 GB the WebAssembly heap can grow to. */
export const MEMORY_LIMIT = '2GB';

export const MEMORY_LIMIT_TEXT = '2 GB';

/** Settings applied once DuckDB is open. The last one stops queries from changing them. */
export const SETTINGS = [
  'SET autoinstall_known_extensions = false',
  'SET autoload_known_extensions = false',
  'SET allow_community_extensions = false',
  `SET memory_limit = '${MEMORY_LIMIT}'`,
  'SET lock_configuration = true',
];
