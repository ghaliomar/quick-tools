// LaTeX tables: tabular, tabular*, tabularx, longtable and array, in a table float or not.

import { layoutCells, MAX_COLS, type Align, type LayoutCell, type Merge } from '../grid';

const LATEX_ENV = /\\begin\s*\{(tabular\*?|tabularx|longtable\*?|array)\}/;
const LATEX_BEGIN = /\\begin\s*\{(tabular\*?|tabularx|longtable\*?|array)\}/g;

type Delim3 = '\t' | ',' | ';';
const DELIMS3: readonly Delim3[] = ['\t', ',', ';'];
type DelimCounts = Record<Delim3, number>;

/** Tabs, commas and semicolons in `s` outside `{…}` and `[…]`, up to a `%` comment. */
function delimsAtTop(s: string): DelimCounts {
  const n: DelimCounts = { '\t': 0, ',': 0, ';': 0 };
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charAt(i);
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '%') break;
    if (ch === '{' || ch === '[') depth++;
    else if ((ch === '}' || ch === ']') && depth) depth--;
    else if (!depth && (ch === '\t' || ch === ',' || ch === ';')) n[ch]++;
  }
  return n;
}

interface LineStats {
  starts: number[];
  per: (DelimCounts | null)[];
  hist: Record<Delim3, Map<number, number>>;
  blank: boolean[];
  nonBlank: number;
}

/**
 * Per line of the text: how many tabs, commas and semicolons it holds as delimited data (null
 * for LaTeX rows with & or \\, and, for commas and semicolons, commands and comments; quoted
 * fields do not count), plus a histogram, so each candidate table is checked without reading
 * the text again.
 */
function lineStats(text: string): LineStats {
  const st: LineStats = {
    starts: [],
    per: [],
    hist: { '\t': new Map(), ',': new Map(), ';': new Map() },
    blank: [],
    nonBlank: 0,
  };
  for (let i = 0; i <= text.length;) {
    let j = text.indexOf('\n', i);
    if (j < 0) j = text.length;
    const t = text.slice(i, j).replace(/^\s+/, '');
    let c: DelimCounts | null = null;
    st.starts.push(i);
    if (!t) st.blank.push(true);
    else {
      st.blank.push(false);
      st.nonBlank++;
      if (!/&|\\\\\s*$/.test(t)) {
        const q = /^[\\%]/.test(t) ? null : t.replace(/"[^"]*"/g, '');
        c = {
          '\t': t.split('\t').length - 1,
          ',': q === null ? 0 : q.split(',').length - 1,
          ';': q === null ? 0 : q.split(';').length - 1,
        };
        for (const d of DELIMS3) {
          if (c[d]) st.hist[d].set(c[d], (st.hist[d].get(c[d]) ?? 0) + 1);
        }
      }
    }
    st.per.push(c);
    i = j + 1;
  }
  return st;
}

/** Index of the line holding `pos`. */
function lineAt(st: LineStats, pos: number): number {
  let lo = 0;
  let hi = st.starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((st.starts[mid] ?? 0) <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * A LaTeX table: `\begin{tabular}` (or tabular*, tabularx, longtable, array) with its `\end`.
 * Text before it on its line may be LaTeX (`{\small`, `\begin{table}[h,t]\caption{a, b}`, math
 * such as `A = \left(`), but a tab, comma or semicolon there outside `{…}` and `[…]` means it is
 * a cell of a TSV or CSV row. So do quotes around it, and so does a delimiter after its `\end`
 * when most other lines hold that many delimiters too (a cheat sheet of snippets).
 */
export function looksLikeLatex(text: string): boolean {
  let m: RegExpExecArray | null;
  let tries = 0;
  let st: LineStats | null = null;
  const ends = new Map<string, { index: number; len: number }>();
  LATEX_BEGIN.lastIndex = 0;
  while ((m = LATEX_BEGIN.exec(text)) && tries++ < 20) {
    const lineStart = text.lastIndexOf('\n', m.index) + 1;
    const prefix = text.slice(lineStart, m.index).replace(/^\s+/, '');
    const pd = delimsAtTop(prefix);
    if (pd['\t'] || pd[','] || pd[';']) continue;
    // Its \end, remembered per environment: no \end after one place means none after later ones.
    const env = m[1] ?? '';
    let cached = ends.get(env);
    if (!cached || (cached.index >= 0 && cached.index < m.index)) {
      const endRe = new RegExp('\\\\end\\s*\\{' + env.replace('*', '\\*') + '\\}', 'g');
      endRe.lastIndex = m.index;
      const e = endRe.exec(text);
      cached = e ? { index: e.index, len: e[0].length } : { index: -1, len: 0 };
      ends.set(env, cached);
    }
    if (cached.index < 0) continue;
    let lineEnd = text.indexOf('\n', cached.index);
    if (lineEnd < 0) lineEnd = text.length;
    const suffix = text.slice(cached.index + cached.len, lineEnd);
    if (/^"\s*([\t,;]|$)/.test(suffix) || (/"$/.test(prefix) && /^"/.test(suffix))) continue; // a quoted cell
    const sd = delimsAtTop(suffix.replace(/\s+$/, ''));
    if (sd['\t'] || sd[','] || sd[';']) {
      // Fields after it: data only when most other lines are split the same way.
      st ??= lineStats(text);
      const stats = st;
      const first = lineAt(stats, lineStart);
      const last = lineAt(stats, lineEnd > lineStart ? lineEnd - 1 : lineStart);
      let own = 0;
      for (let k = first; k <= last; k++) if (!stats.blank[k]) own++;
      const others = stats.nonBlank - own;
      const data = DELIMS3.some((d) => {
        if (!sd[d]) return false;
        let same = stats.hist[d].get(sd[d]) ?? 0;
        for (let k = first; k <= last; k++) if (stats.per[k]?.[d] === sd[d]) same--;
        return same >= Math.max(2, own) && same * 2 >= others;
      });
      if (data) continue;
    }
    return true;
  }
  return false;
}

interface Span {
  text: string;
  end: number;
}

/** A balanced `{…}` group at `i` (after optional spaces), or null. */
export function group(s: string, i: number): Span | null {
  while (i < s.length && /\s/.test(s.charAt(i))) i++;
  if (s[i] !== '{') return null;
  for (let j = i, depth = 0; j < s.length; j++) {
    if (s[j] === '\\') {
      j++;
      continue;
    }
    if (s[j] === '{') depth++;
    else if (s[j] === '}' && --depth === 0) return { text: s.slice(i + 1, j), end: j + 1 };
  }
  return null;
}

/**
 * An optional `[…]` argument at `i`; `text` is null (and `end` is `i`) when there is none.
 * Optional arguments are short, so the search for the closing ] stops at the end of the line
 * and after 500 characters: an unclosed [ cannot make parsing quadratic.
 */
export function optional(s: string, i: number): { text: string | null; end: number } {
  let j = i;
  while (j < s.length && /[ \t]/.test(s.charAt(j))) j++;
  if (s[j] !== '[') return { text: null, end: i };
  for (let k = j, depth = 0, stop = Math.min(s.length, j + 500); k < stop; k++) {
    if (s[k] === '\n') break;
    if (s[k] === '\\') {
      k++;
      continue;
    }
    if (s[k] === '[') depth++;
    else if (s[k] === ']' && --depth === 0) return { text: s.slice(j + 1, k), end: k + 1 };
  }
  return { text: null, end: i };
}

/** Removes `%` comments (not `\%`); as in TeX, a comment also swallows its line break. */
export function stripComments(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') {
      out += s.charAt(i) + s.charAt(i + 1);
      i++;
      continue;
    }
    if (s[i] === '%') {
      while (i < s.length && s[i] !== '\n') i++;
      continue;
    }
    out += s[i];
  }
  return out;
}

/**
 * Column alignments from a column spec such as `|l|*{3}{r}|p{4cm}S[table-format=2.1]@{}`. At
 * most MAX_COLS + 1 columns (to tell a table that is too wide), however large a `*{n}{…}` is.
 */
export function specAligns(spec: string, depth = 0): Align[] {
  const out: Align[] = [];
  let i = 0;
  while (i < spec.length && out.length <= MAX_COLS) {
    const ch = spec.charAt(i);
    if (ch === '@' || ch === '!' || ch === '>' || ch === '<') {
      const g = group(spec, i + 1);
      i = g ? g.end : i + 1;
      continue;
    }
    if (ch === '*') {
      const n = group(spec, i + 1);
      const body = n && group(spec, n.end);
      if (n && body) {
        const inner = depth < 8 ? specAligns(body.text, depth + 1) : [];
        const times = Math.min(parseInt(n.text, 10) || 0, MAX_COLS + 1);
        for (let t = 0; t < times && inner.length && out.length <= MAX_COLS; t++)
          for (const x of inner) out.push(x);
        i = body.end;
      } else i++;
      continue;
    }
    if (ch === 'p' || ch === 'm' || ch === 'b') {
      const g = group(spec, i + 1);
      out.push('l');
      i = g ? g.end : i + 1;
      continue;
    }
    if (ch === 'S' || ch === 's') {
      // siunitx
      out.push('r');
      i = optional(spec, i + 1).end;
      continue;
    }
    if (ch === 'D') {
      // dcolumn
      const a = group(spec, i + 1);
      const b = a && group(spec, a.end);
      const d = b && group(spec, b.end);
      out.push('r');
      i = d ? d.end : i + 1;
      continue;
    }
    if (ch === 'w' || ch === 'W') {
      // array's w{align}{width}
      const wa = group(spec, i + 1);
      const ww = wa && group(spec, wa.end);
      out.push(wa && /^\s*[lcr]\s*$/.test(wa.text) ? (wa.text.trim() as Align) : 'l');
      i = ww ? ww.end : i + 1;
      continue;
    }
    if (ch === 'l' || ch === 'c' || ch === 'r') {
      out.push(ch);
      i++;
      continue;
    }
    if (/[A-Za-z]/.test(ch)) {
      // tabulary's L/C/R; X, J or a \newcolumntype, whose arguments (L{3cm}) are not columns.
      out.push(ch === 'L' || ch === 'C' || ch === 'R' ? (ch.toLowerCase() as Align) : 'l');
      i++;
      for (let k = 0; k < 4; k++) {
        const arg = group(spec, i);
        if (!arg) break;
        i = arg.end;
      }
      continue;
    }
    i++;
  }
  return out.slice(0, MAX_COLS + 1);
}

/**
 * Splits at top-level separators (`sepLen` tells how long a separator is at `i`, or 0): not
 * inside braces, and not inside a nested environment such as a tabular or minipage in a cell.
 */
function splitTop(s: string, sepLen: (s: string, i: number) => number): string[] {
  const parts: string[] = [];
  let cur = '';
  let depth = 0;
  let env = 0;
  let m: RegExpExecArray | null;
  for (let i = 0; i < s.length; i++) {
    const len = depth === 0 && env === 0 ? sepLen(s, i) : 0;
    if (len) {
      parts.push(cur);
      cur = '';
      i += len - 1;
      continue;
    }
    if (s[i] === '\\') {
      if ((m = /^\\(begin|end)\s*\{[^}]*\}/.exec(s.slice(i, i + 64)))) {
        env = Math.max(0, env + (m[1] === 'begin' ? 1 : -1));
        cur += m[0];
        i += m[0].length - 1;
        continue;
      }
      cur += s.charAt(i) + s.charAt(i + 1);
      i++;
      continue;
    }
    if (s[i] === '{') depth++;
    else if (s[i] === '}') depth = Math.max(0, depth - 1);
    cur += s[i];
  }
  parts.push(cur);
  return parts;
}

function rowBreak(s: string, i: number): number {
  if (s[i] === '\\' && s[i + 1] === '\\') {
    let j = i + 2;
    if (s[j] === '*') j++;
    return optional(s, j).end - i; // \\[2pt] spacing goes with the break
  }
  const m = /^\\(tabularnewline|cr)(?![A-Za-z])/.exec(s.slice(i, i + 16));
  return m ? m[0].length : 0;
}

function cellBreak(s: string, i: number): number {
  return s[i] === '&' ? 1 : 0;
}

// Rules and other row-level commands at the start of a row.
const LEAD =
  /^\s*\\(hline|toprule|midrule|bottomrule|morecmidrules|endfirsthead|endhead|endfoot|endlastfoot|addlinespace|cline|cmidrule|cdashline|hdashline|specialrule|hhline|rowcolor|arrayrulecolor|noalign)(?![A-Za-z])/;

function leadingRules(s: string): { rest: string; rules: string[] } {
  const rules: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = LEAD.exec(s))) {
    let name = m[1] ?? '';
    let i = m[0].length;
    if (
      name === 'cline' ||
      name === 'cmidrule' ||
      name === 'cdashline' ||
      name === 'hhline' ||
      name === 'noalign'
    ) {
      i = optional(s, i).end;
      if (name === 'cmidrule') {
        const p = /^\s*\([^)]*\)/.exec(s.slice(i));
        if (p) i += p[0].length;
      }
      const g = group(s, i);
      i = g ? g.end : i;
    } else if (name === 'specialrule') {
      for (let k = 0; k < 3; k++) {
        const g2 = group(s, i);
        i = g2 ? g2.end : i;
      }
    } else if (name === 'rowcolor' || name === 'arrayrulecolor') {
      i = optional(s, i).end;
      const g3 = group(s, i);
      i = g3 ? g3.end : i;
    } else i = optional(s, i).end;
    if (name === 'cdashline') name = 'cline';
    if (name === 'hdashline') name = 'hline';
    rules.push(name);
    s = s.slice(i);
  }
  return { rest: s, rules };
}

const TEX_WORDS: Record<string, string | undefined> = Object.assign(Object.create(null) as object, {
  textbackslash: '\\',
  textasciitilde: '~',
  textasciicircum: '^',
  textless: '<',
  textgreater: '>',
  textbar: '|',
});

/**
 * Names of commands seen, as keys. An object rather than a set: its key order (names that are
 * numbers first) is the order the info line lists them in.
 */
export type Macros = Record<string, true>;

export function newMacros(): Macros {
  return Object.create(null) as Macros;
}

/**
 * Undoes the escapes this page (and most people) write and keeps any other command as text.
 * The names of those commands are added to `macros`.
 */
export function unescapeTex(s: string, macros: Macros): string {
  let out = '';
  s = s.replace(/\s+/g, ' ');
  for (let i = 0; i < s.length; i++) {
    const ch = s.charAt(i);
    if (ch === '\\') {
      const nx = s[i + 1];
      if (nx && '&%$#_{} '.includes(nx)) {
        out += nx;
        i++;
        continue;
      }
      const m = /^\\([A-Za-z]+)(\{\}| ?)/.exec(s.slice(i));
      const word = m && TEX_WORDS[m[1] ?? ''];
      if (m && word) {
        out += word;
        i += m[0].length - 1;
        continue;
      }
      // Always matches: a backslash, then a word, a character or nothing.
      const cm = /^\\([A-Za-z]+|.?)/.exec(s.slice(i));
      const name = cm?.[0] ?? '\\';
      if (cm?.[1]) macros[cm[1]] = true;
      out += name;
      i += name.length - 1;
      continue;
    }
    out += ch === '~' ? ' ' : ch; // ~ is a non-breaking space
  }
  return out.trim();
}

/**
 * A cell's text and spans: `\multicolumn{n}{spec}{…}` and `\multirow{n}[…]{width}[…]{…}`, in
 * either nesting, with outer braces (siunitx columns need non-numbers braced) unwrapped.
 */
function parseLatexCell(
  raw: string,
  macros: Macros,
): Required<Pick<LayoutCell, 'text' | 'cs' | 'rs'>> {
  // An empty group before [ or * only keeps them from a \\ or rule before the cell.
  let s = raw.trim().replace(/^\{\}(?=[*[])/, '');
  let cs = 1;
  let rs = 1;
  for (let pass = 0; pass < 6; pass++) {
    let m: RegExpExecArray | null;
    const b = group(s, 0);
    if (b && b.end === s.length) {
      s = b.text.trim();
      continue;
    }
    if ((m = /^\\multicolumn(?![A-Za-z])/.exec(s))) {
      const n = group(s, m[0].length);
      const spec = n && group(s, n.end);
      const body = spec && group(s, spec.end);
      if (!n || !body || body.end !== s.length) break;
      cs = Math.max(1, parseInt(n.text, 10) || 1);
      s = body.text.trim();
    } else if ((m = /^\\multirow(?![A-Za-z])/.exec(s))) {
      // \multirow[vpos]{n}[struts]{width}[fixup]{text}; the width may be a bare * or =.
      const o0 = optional(s, m[0].length);
      const k = group(s, o0.end);
      const o1 = k && optional(s, k.end);
      let wdt: { end: number } | null = null;
      if (o1) {
        wdt = group(s, o1.end);
        if (!wdt) {
          const bare = /^\s*[*=]/.exec(s.slice(o1.end));
          if (bare) wdt = { end: o1.end + bare[0].length };
        }
      }
      const o2 = wdt && optional(s, wdt.end);
      const body2 = o2 && group(s, o2.end);
      if (!k || !body2 || body2.end !== s.length) break;
      rs = parseInt(k.text, 10) || 1;
      s = body2.text.trim();
    } else break;
  }
  return { text: unescapeTex(s, macros), cs, rs };
}

/** What a LaTeX table says about how it was written. */
export interface LatexTable {
  rows: string[][];
  merges: Merge[];
  aligns: Align[];
  /** Whether there is a header row; null when the rules do not say. */
  header: boolean | null;
  headCount: number;
  env: string | null;
  style: 'booktabs' | 'grid' | null;
  siunitx: boolean;
  float: boolean;
  caption: string | null;
  label: string | null;
  /** Commands kept as text, other than \multicolumn and \multirow. */
  macros: string[];
}

interface Item {
  marker?: string;
  cells?: LayoutCell[];
  rules?: string[];
  after?: string[];
}

/** Parses the first tabular-like environment in `text`. */
export function parseLatex(text: string): LatexTable {
  const src = stripComments(text);
  const m = LATEX_ENV.exec(src);
  if (!m) {
    return {
      rows: [],
      merges: [],
      aligns: [],
      header: null,
      headCount: 0,
      env: null,
      style: null,
      siunitx: false,
      float: false,
      caption: null,
      label: null,
      macros: [],
    };
  }
  const env = m[1] ?? 'tabular';
  let i = m.index + m[0].length;
  if (env === 'tabular*' || env === 'tabularx') {
    const wd = group(src, i);
    if (wd) i = wd.end;
  }
  i = optional(src, i).end;
  const spec = group(src, i);
  const specText = spec ? spec.text : '';
  i = spec ? spec.end : i;
  // The body runs to the matching \end{env}.
  const endRe = new RegExp('\\\\(begin|end)\\s*\\{' + env.replace('*', '\\*') + '\\}', 'g');
  let depth = 1;
  let end = src.length;
  let e: RegExpExecArray | null;
  endRe.lastIndex = i;
  while ((e = endRe.exec(src))) {
    depth += e[1] === 'begin' ? 1 : -1;
    if (depth === 0) {
      end = e.index;
      break;
    }
  }
  const body = src.slice(i, end);
  const macros = newMacros();
  let caption: string | null = null;
  let label: string | null = null;
  const cap = /\\caption(?![A-Za-z])\s*(\[[^\]]*\])?/.exec(src);
  const capG = cap && group(src, cap.index + cap[0].length);
  if (capG) caption = unescapeTex(capG.text, newMacros());
  const lab = /\\label\s*\{([^}]*)\}/.exec(src);
  if (lab) label = lab[1] ?? '';

  // Rows (with the rules written before each) and longtable's \endfirsthead etc. markers, in order.
  const items: Item[] = [];
  let pending: string[] = [];
  let lastRow = -1; // index in items of the last row
  const chunks = splitTop(body, rowBreak);
  chunks.forEach((chunk, ci) => {
    const lr = leadingRules(chunk);
    for (const r of lr.rules) {
      if (/^end(firsthead|head|foot|lastfoot)$/.test(r)) {
        // Rules written before a longtable marker (\midrule\endfirsthead) close the block above.
        const row = items[lastRow];
        if (row) {
          const after = row.after ?? (row.after = []);
          after.push(...pending);
        }
        pending = [];
        items.push({ marker: r });
      } else pending.push(r);
    }
    const rest = lr.rest.trim();
    // Every \\ ends a row, even an empty one; only what follows the last \\ may be nothing.
    if (!rest) {
      if (ci < chunks.length - 1) {
        lastRow = items.push({ cells: [{ text: '', cs: 1, rs: 1 }], rules: pending }) - 1;
        pending = [];
      }
      return;
    }
    if (/^\\caption(?![A-Za-z])/.test(rest) || /^\\label\s*\{/.test(rest)) return; // longtable caption row
    lastRow =
      items.push({
        cells: splitTop(rest, cellBreak).map((c) => parseLatexCell(c, macros)),
        rules: pending,
      }) - 1;
    pending = [];
  });
  // longtable: rows before \endfirsthead (or, without one, before \endhead) are the head; the
  // repeated head and the "continued" foot are dropped; the last foot goes at the end.
  const top: Item[] = [];
  const mid: Item[] = [];
  const bottom: Item[] = [];
  let prev: string | null = null;
  // The first marker after each item, found in one pass from the end.
  const nextMarker: (string | null)[] = [];
  for (let q = items.length - 1, nm: string | null = null; q >= 0; q--) {
    nextMarker[q] = nm;
    nm = items[q]?.marker ?? nm;
  }
  items.forEach((it, k) => {
    if (it.marker) {
      prev = it.marker;
      return;
    }
    const next = nextMarker[k];
    let zone: 'top' | 'mid' | 'bottom' | 'drop';
    if (!prev) zone = next === 'endfirsthead' || next === 'endhead' ? 'top' : 'mid';
    else if (prev === 'endfirsthead') zone = 'drop';
    else if (prev === 'endhead')
      zone = next === 'endfoot' ? 'drop' : next === 'endlastfoot' ? 'bottom' : 'mid';
    else if (prev === 'endfoot') zone = next === 'endlastfoot' ? 'bottom' : 'mid';
    else zone = 'mid';
    if (zone === 'top') top.push(it);
    else if (zone === 'mid') mid.push(it);
    else if (zone === 'bottom') bottom.push(it);
  });
  // rulesBefore[k]: the rules between row k-1 and row k of the kept rows, in their final order.
  const rows: LayoutCell[][] = [];
  const rulesBefore: string[][] = [];
  const kept = [...top, ...mid, ...bottom];
  kept.forEach((row, k) => {
    rows.push(row.cells ?? []);
    rulesBefore.push([...(kept[k - 1]?.after ?? []), ...(row.rules ?? [])]);
  });
  rulesBefore.push([...(kept[kept.length - 1]?.after ?? []), ...pending]);

  const g = layoutCells(rows, true);
  const aligns = specAligns(specText);
  // Header: the rows above the first \midrule (booktabs), or above an \hline that is not
  // repeated after the next row (a grid that only rules off its header).
  let header: boolean | null = null;
  let headCount = 0;
  const n = g.rows.length;
  const has = (k: number, names: readonly string[]) =>
    (rulesBefore[k] ?? []).some((r) => names.includes(r));
  for (let k = 1; k < n && !headCount; k++) if (has(k, ['midrule'])) headCount = k;
  // A boundary inside a \multirow has no rule of its own: that says nothing about a header.
  // crossed[k]: the boundary above row k is inside one.
  const crossed: boolean[] = [];
  for (const mg of g.merges) for (let r = mg.r + 1; r < mg.r + mg.rs; r++) crossed[r] = true;
  for (let k = 1; k < n - 1 && !headCount; k++) {
    if (has(k, ['hline']) && !has(k + 1, ['hline', 'cline', 'cmidrule']) && !crossed[k + 1])
      headCount = k;
  }
  const allRules = rulesBefore.flat();
  if (headCount) header = true;
  // booktabs without a \midrule: no header, unless group \cmidrules show a header that fills
  // the whole table.
  else if (n > 1 && has(0, ['toprule']) && !allRules.includes('cmidrule')) header = false;
  const style =
    allRules.includes('toprule') || allRules.includes('midrule')
      ? 'booktabs'
      : allRules.includes('hline') || specText.includes('|')
        ? 'grid'
        : null;
  return {
    rows: g.rows,
    merges: g.merges,
    aligns,
    header,
    headCount,
    env,
    style,
    siunitx: /(^|[^\\])S/.test(specText.replace(/\{[^}]*\}/g, '')),
    float: /\\begin\s*\{table\*?\}/.test(src),
    caption,
    label,
    macros: Object.keys(macros).filter((k) => k !== 'multicolumn' && k !== 'multirow'),
  };
}
