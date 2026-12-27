// Table names for opened files: `sales 2024.csv` becomes `sales_2024`. Names are plain
// identifiers, so they can be typed in a query without quotes.

/**
 * DuckDB 1.4 keywords that cannot name a table without quotes: the reserved ones, and those
 * that may only name types, functions or columns (`duckdb_keywords()`).
 */
const KEYWORDS = new Set(
  (
    'all analyse analyze and any array as asc asymmetric both case cast check collate column ' +
    'constraint create default deferrable desc describe distinct do else end except false fetch ' +
    'for foreign from group having in initially intersect into lambda lateral leading limit not ' +
    'null offset on only or order pivot pivot_longer pivot_wider placing primary qualify ' +
    'references returning select show some summarize symmetric table then to trailing true union ' +
    'unique unpivot using variadic when where window with ' +
    'anti asof at authorization binary by collation columns concurrently cross freeze full ' +
    'generated glob ilike inner is isnull join left like map natural notnull outer overlaps ' +
    'positional right semi similar struct tablesample try_cast unpack verbose ' +
    'between bigint bit boolean char character coalesce dec decimal exists extract float grouping ' +
    'grouping_id inout int integer interval national nchar none nullif numeric out overlay ' +
    'position precision real row setof smallint substring time timestamp treat trim values ' +
    'varchar xmlattributes xmlconcat xmlelement xmlexists xmlforest xmlnamespaces xmlparse xmlpi ' +
    'xmlroot xmlserialize xmltable'
  ).split(' '),
);

/** True for a word that needs quotes as a table name. */
export function isKeyword(name: string): boolean {
  return KEYWORDS.has(name.toLowerCase());
}

/** A file name without its extension (`sales.2024.csv` gives `sales.2024`). */
export function baseName(fileName: string): string {
  const name = fileName.replace(/^.*[\\/]/, '');
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/**
 * A table name from any text: lower case, accents dropped, other characters as `_`, and `data`
 * when nothing is left. A name starting with a digit gets `t_` in front, and a keyword gets
 * `_table` after it.
 */
export function cleanName(text: string): string {
  let name = text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!name) name = 'data';
  if (/^[0-9]/.test(name)) name = `t_${name}`;
  if (isKeyword(name)) name = `${name}_table`;
  return name;
}

/** `name`, or `name_2`, `name_3`… when it is taken. Names compare without regard to case. */
export function uniqueName(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((t) => t.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  for (let i = 2; ; i++) {
    const candidate = `${name}_${i}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/** The table name for an opened file, or for one sheet of a workbook with several. */
export function tableName(fileName: string, taken: Iterable<string>, sheet?: string): string {
  const base = baseName(fileName);
  return uniqueName(cleanName(sheet === undefined ? base : `${base}_${sheet}`), taken);
}

/** Why a typed table name cannot be used, or null when it can. */
export function nameProblem(name: string, current: string, taken: Iterable<string>): string | null {
  if (!name) return 'Enter a name.';
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
    return 'Use letters, digits and _ only, not starting with a digit.';
  if (isKeyword(name)) return `“${name}” is an SQL keyword.`;
  const lower = name.toLowerCase();
  for (const t of taken) {
    if (t.toLowerCase() === lower && t.toLowerCase() !== current.toLowerCase())
      return 'Another table has this name.';
  }
  return null;
}
