// Records a differential corpus for the Table Converter from the page before the port
// (public/table.html at LEGACY_COMMIT), into tests/golden/table-corpus/:
//
// - text.json: seeded inputs (random text, delimited, Markdown, LaTeX and mutated LaTeX), each
//   with what the old parser read and every serializer's output.
// - paste.json: clipboard HTML and plain text pairs, each with the old page's paste decision.
// - chrome-copies.json: tables copied in Chromium with a real selection and `copy` command,
//   as { name, source, text, html } (the clipboard's text/plain and text/html).
//
// The old code runs in Chromium. `npm run golden:table-corpus` writes the files again; with
// the same seed and Chromium version the output is the same.

import { execFileSync } from 'node:child_process';
import { chromium, type Page } from '@playwright/test';
import { jsonText, writeGolden } from './files.ts';

export const LEGACY_COMMIT = '8c0145030dedec2e3c9b28f8ba11b38bdcdd25f7';
const ORIGIN = 'https://corpus.invalid';

// ---------- seeded inputs ----------

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const R = rng(20261227);
const int = (n: number) => Math.floor(R() * n);
const pick = <T>(a: readonly T[]): T => a[int(a.length)] as T;
const chance = (p: number) => R() < p;

const ATOMS = [
  'a',
  'b',
  'x',
  '1',
  '3.5',
  '-0.5',
  '007',
  '1,5',
  ' ',
  '\t',
  ',',
  ';',
  '|',
  '"',
  '""',
  '\n',
  '\r\n',
  '\\',
  '&',
  '%',
  '$',
  '#',
  '_',
  '{',
  '}',
  '~',
  '^',
  '<',
  '>',
  '<br>',
  '\\<br>',
  '\\|',
  'é',
  '😀',
  '\u00a0',
  '\\\\',
  '\\hline',
  '\\begin{tabular}{lc}',
  '\\end{tabular}',
  '\\multicolumn{2}{c}{',
  '\\multirow{2}{*}{',
  '---',
  '|---|',
  ':-:',
  '[',
  '*',
  '\\toprule',
  '\\midrule',
  '\\verb|&|',
  '$x^2$',
  '\\textbf{',
  '%c\n',
  '\\&',
  '\\_',
  '\\\\[2pt]',
  '2024',
];
const CELLS = [
  '',
  '',
  'a',
  'Alpha beta',
  '12',
  '3.14',
  '-2',
  '+7',
  '1e5',
  '(3)',
  '$5',
  '50%',
  '1,234',
  '007',
  'x"y',
  '"q"',
  'a,b',
  'a;b',
  'a|b',
  'tab\there',
  'line\nbreak',
  '  pad  ',
  'é ü',
  '漢字',
  '😀',
  'a & b',
  '#2',
  'a_b',
  '{x}',
  '~',
  '<tag>',
  '\\cmd',
  '<br>',
  'x<br>y',
  '__proto__',
  '2024',
  '−3',
];

function randomText() {
  let s = '';
  for (let i = 0, n = 1 + int(40); i < n; i++) s += pick(ATOMS);
  return s;
}
const cell = () => (chance(0.1) ? randomText().slice(0, 10) : pick(CELLS));

function delimited() {
  const d = pick(['\t', ',', ';', '|']);
  const nl = chance(0.3) ? '\r\n' : '\n';
  const w = 1 + int(5);
  const lines: string[] = [];
  for (let r = 0, h = 1 + int(6); r < h; r++) {
    const cs: string[] = [];
    for (let c = 0, ww = chance(0.15) ? 1 + int(w + 2) : w; c < ww; c++) {
      const t = cell();
      cs.push(
        chance(0.15) || t.includes(d) || /["\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t,
      );
    }
    lines.push(d === '|' && chance(0.5) ? `| ${cs.join(' | ')} |` : cs.join(d));
    if (chance(0.08)) lines.push('');
  }
  return lines.join(nl) + (chance(0.3) ? nl : '');
}

function markdown() {
  const w = 1 + int(4);
  const row = (cs: string[]) => `| ${cs.join(' | ')} |`;
  const mdCell = () => cell().replace(/\n/g, '<br>').replace(/\|/g, '\\|');
  const lines = [row(Array.from({ length: w }, mdCell))];
  lines.push(row(Array.from({ length: w }, () => pick(['---', ':---', '---:', ':-:', '-']))));
  for (let r = 0, h = int(5); r < h; r++)
    lines.push(row(Array.from({ length: chance(0.85) ? w : 1 + int(w + 1) }, mdCell)));
  if (chance(0.2)) lines.unshift('Some intro');
  return lines.join(chance(0.2) ? '\r\n' : '\n');
}

const SPECS = [
  'l',
  'c',
  'r',
  'p{2cm}',
  'S',
  'S[table-format=2.1]',
  'X',
  '|',
  '@{}',
  '*{2}{c}',
  'w{c}{1cm}',
];
function texCell() {
  let base = pick([
    'a',
    'Alpha',
    '1.5',
    '-2',
    '12',
    '',
    '',
    '$x^2$',
    '\\textbf{b}',
    '{c}',
    '\\& x',
    '50\\%',
    'a\\_b',
    '\\textbackslash{}',
    '\\verb|&|',
    'a~b',
    '\\emph{y}',
    '\\cellcolor{gray}',
    '漢字',
    '{}[x]',
    '\\begin{tabular}{c}a\\\\b\\end{tabular}',
  ]);
  if (chance(0.15))
    base = `\\multicolumn{${pick(['2', '3', '1'])}}{${pick(['c', '|c|', 'l'])}}{${base}}`;
  if (chance(0.12)) base = `\\multirow{${pick(['2', '3', '-2'])}}{*}{${base}}`;
  return base;
}
function latex() {
  const env = pick(['tabular', 'tabular*', 'tabularx', 'longtable', 'array']);
  const w = 1 + int(4);
  let s = chance(0.3)
    ? '\\begin{table}[h]\n\\centering\n\\caption{A caption}\n\\label{tab:x}\n'
    : '';
  s += `\\begin{${env}}${env === 'tabular*' || env === 'tabularx' ? '{\\linewidth}' : ''}{${Array.from({ length: w }, () => pick(SPECS)).join('')}}\n`;
  const booktabs = chance(0.5);
  s += booktabs ? '\\toprule\n' : chance(0.5) ? '\\hline\n' : '';
  for (let r = 0, h = 1 + int(6); r < h; r++) {
    s += Array.from({ length: chance(0.85) ? w : 1 + int(w + 1) }, texCell).join(' & ') + ' \\\\\n';
    if (r === 0 && chance(0.6)) s += booktabs ? '\\midrule\n' : '\\hline\n';
    if (env === 'longtable' && r === 0 && chance(0.4))
      s += pick(['\\endfirsthead\n', '\\endhead\n']);
  }
  s += booktabs ? '\\bottomrule\n' : '';
  s += `\\end{${env}}`;
  if (s.startsWith('\\begin{table}')) s += '\n\\end{table}';
  if (chance(0.08)) s = `"${s}",x`;
  return s;
}
function mutate(s: string) {
  for (let i = 0, k = 1 + int(4); i < k; i++) {
    const p = int(s.length + 1);
    const op = int(3);
    if (op === 0) s = s.slice(0, p) + pick(ATOMS) + s.slice(p);
    else if (op === 1) s = s.slice(0, p) + s.slice(p + 1 + int(3));
    else {
      const q = int(s.length + 1);
      s = s.slice(0, p) + s.slice(q, q + int(10)) + s.slice(p);
    }
  }
  return s;
}

const MODES = ['auto', 'tab', 'comma', 'semicolon', 'pipe', 'md', 'latex'] as const;
const TEX_OPTIONS = [
  { style: 'grid' },
  { escape: false },
  { siunitx: true },
  { float: true, caption: 'Cap & x', label: 'tab:{x}' },
  { style: 'grid', siunitx: true, escape: false },
];

export interface TextCase {
  kind: string;
  text: string;
  mode: (typeof MODES)[number];
  header: boolean;
  override: ('l' | 'c' | 'r' | null)[];
  latexOptions: Record<string, unknown>;
}

function textCases(): TextCase[] {
  const kinds: [string, () => string, number][] = [
    ['random', randomText, 60],
    ['delimited', delimited, 70],
    ['markdown', markdown, 50],
    ['latex', latex, 60],
    ['mutated-latex', () => mutate(latex()), 60],
  ];
  const out: TextCase[] = [];
  for (const [kind, make, n] of kinds) {
    for (let i = 0; i < n; i++) {
      out.push({
        kind,
        text: make(),
        mode: chance(0.7) ? 'auto' : pick(MODES),
        header: chance(0.7),
        override: chance(0.3)
          ? Array.from({ length: 1 + int(4) }, () => pick(['l', 'c', 'r', null] as const))
          : [],
        latexOptions: pick(TEX_OPTIONS),
      });
    }
  }
  return out;
}

// ---------- clipboard pairs ----------

const MERGED_TEXT = 'Region\tSales\t\n\tQ1\tQ2\nNorth\t10\t12.5\nSouth\t8\t9\nTotal\t\t39.5\n';
const MERGED_HTML =
  '<meta charset="utf-8"><table><tbody><tr><td rowspan="2">Region</td><td colspan="2">Sales</td></tr>' +
  '<tr><td>Q1</td><td>Q2</td></tr><tr><td>North</td><td>10</td><td>12.5</td></tr>' +
  '<tr><td>South</td><td>8</td><td>9</td></tr><tr><td colspan="2">Total</td><td>39.5</td></tr></tbody></table>';

/** Tables copied in Chromium for chrome-copies.json. */
const CHROME_TABLES: Record<string, string> = {
  'web-blocks':
    '<table><tr><th rowspan="2">A</th><th colspan="2">Group</th></tr><tr><th>x</th><th>y</th></tr>' +
    '<tr><td></td><td><p>para</p></td><td>1</td></tr><tr><td>r<br>2</td><td></td><td><div>d</div></td></tr></table>',
  caption:
    '<table><caption>My caption</caption><thead><tr><th colspan="2">H</th></tr></thead>' +
    '<tbody><tr><td>a</td><td>b</td></tr></tbody></table>',
  'section-end':
    '<table><thead><tr><th rowspan="3">Tall head</th><th>h2</th></tr></thead>' +
    '<tbody><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></tbody></table>',
  'hidden-row':
    '<table><tr><td rowspan="3">M</td><td>1</td></tr><tr style="display:none"><td>hidden</td></tr>' +
    '<tr><td>3</td></tr><tr><td>x</td><td>y</td></tr></table>',
  'empty-lead':
    '<table><tr><td></td><td></td><td colspan="2">top</td></tr><tr><td>a</td><td>b</td><td>c</td><td>d</td></tr></table>',
  'rowspan-zero':
    '<table><tbody><tr><td rowspan="0">all</td><td>1</td></tr><tr><td>2</td></tr></tbody>' +
    '<tbody><tr><td>n</td><td>3</td></tr></tbody></table>',
  'merged-scores':
    '<table><thead><tr><th rowspan="2">Name</th><th colspan="2">Scores</th></tr><tr><th>Test 1</th><th>Test 2</th></tr></thead>' +
    '<tbody><tr><td>Ada</td><td>90</td><td>95</td></tr><tr><td>Alan</td><td>85</td><td>88</td></tr></tbody></table>',
  'lists-and-pre':
    '<table><tr><td colspan="2"><ul><li>one</li><li>two</li></ul></td></tr><tr><td><pre>a  b\nc</pre></td><td>x&nbsp;y</td></tr></table>',
};

export interface PasteCase {
  name: string;
  plain: string;
  html: string;
  whole: boolean;
  mode: 'auto' | 'tab';
}

function htmlCell(tag: string) {
  const t = pick([
    'A',
    'b c',
    '12',
    '',
    ' ',
    '&nbsp;',
    'x<br>y',
    '<p>para</p>',
    '<div>d</div>',
    '<br>lead',
    'trail<br>',
    '<b>bold</b>',
    'é',
  ]);
  let attrs = '';
  if (chance(0.3)) attrs += ` colspan="${pick(['2', '3', '0', ' 2', 'x'])}"`;
  if (chance(0.3)) attrs += ` rowspan="${pick(['2', '3', '0', '-1'])}"`;
  if (chance(0.05)) attrs += ' style="mso-ignore:colspan"';
  return `<${tag}${attrs}>${t}</${tag}>`;
}
function randomTable() {
  let s = '<table>';
  if (chance(0.2)) s += '<caption>Cap</caption>';
  const rows = (n: number, th: boolean) => {
    let out = '';
    for (let r = 0; r < n; r++) {
      out += chance(0.05) ? '<tr style="display:none">' : '<tr>';
      for (let c = 0, w = 1 + int(4); c < w; c++) out += htmlCell(th || chance(0.1) ? 'th' : 'td');
      out += '</tr>';
    }
    return out;
  };
  if (chance(0.3)) s += `<thead>${rows(1 + int(2), true)}</thead>`;
  s += `<tbody>${rows(1 + int(4), false)}</tbody></table>`;
  return s;
}

// ---------- recording ----------

declare global {
  interface Window {
    TableCore: {
      fromCells(rows: unknown, header: unknown, opts: unknown): Record<string, unknown>;
      parse(text: string, mode: string): Record<string, unknown>;
      toLatex(model: unknown, opts?: unknown): unknown;
      toMarkdown(model: unknown): string;
      toHtml(model: unknown): string;
      toCsv(model: unknown): string;
      toTsv(model: unknown): string;
      toJson(model: unknown): string;
    };
  }
}

/** The clipboard after copying `html` rendered in the page, as Chrome writes it. */
async function chromeCopy(page: Page, html: string) {
  return page.evaluate(async (source) => {
    const holder = document.createElement('div');
    holder.innerHTML = source;
    document.body.replaceChildren(holder);
    const range = document.createRange();
    range.selectNodeContents(holder);
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.execCommand('copy');
    const out: Record<string, string> = {};
    for (const item of await navigator.clipboard.read())
      for (const type of item.types) out[type] = await (await item.getType(type)).text();
    return { text: out['text/plain'] ?? '', html: out['text/html'] ?? '' };
  }, html);
}

async function main() {
  const legacy = execFileSync('git', ['show', `${LEGACY_COMMIT}:public/table.html`], {
    encoding: 'utf8',
  });
  const pasteStart = legacy.indexOf('  // ---------- pasting tables with merged cells ----------');
  const pasteEnd = legacy.indexOf('  // A paste is handled in two steps');
  if (pasteStart < 0 || pasteEnd < 0) throw new Error('paste code not found in the old page');
  const pasteCode = legacy.slice(pasteStart, pasteEnd);

  const browser = await chromium.launch();
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  await context.route(`${ORIGIN}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    const body =
      path === '/table.html' ? legacy : '<!doctype html><title>copy</title><body></body>';
    return route.fulfill({ status: 200, contentType: 'text/html', body });
  });

  const copier = await context.newPage();
  await copier.goto(`${ORIGIN}/copy.html`);
  const chromeCopies = [];
  for (const [name, source] of Object.entries(CHROME_TABLES))
    chromeCopies.push({ name, source, ...(await chromeCopy(copier, source)) });

  const page = await context.newPage();
  await page.goto(`${ORIGIN}/table.html`);

  const cases = textCases();
  const text = await page.evaluate((list) => {
    const T = window.TableCore;
    const tryCall = <V>(f: () => V) => {
      try {
        return { ok: f() };
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    };
    return list.map((c) => {
      const parsed = tryCall(() => T.parse(c.text, c.mode));
      if ('error' in parsed) return { ...c, parse: { error: parsed.error } };
      const p = parsed.ok as {
        rows: string[][];
        merges?: unknown[];
        aligns?: unknown[];
        header?: boolean | null;
        headCount?: number;
        format?: string | null;
        ragged?: boolean;
        env?: string;
        style?: string | null;
        siunitx?: boolean;
        float?: boolean;
        caption?: string | null;
        label?: string | null;
        macros?: string[];
      };
      const parse = {
        rows: p.rows,
        merges: p.merges ?? [],
        aligns: (p.aligns ?? []).map((a) => a ?? null),
        header: p.header ?? null,
        headCount: p.headCount ?? 0,
        format: p.format ?? null,
        ragged: !!p.ragged,
        ...(p.format === 'latex' && p.rows.length
          ? {
              latex: {
                env: p.env ?? null,
                style: p.style ?? null,
                siunitx: !!p.siunitx,
                float: !!p.float,
                caption: p.caption ?? null,
                label: p.label ?? null,
                macros: p.macros ?? [],
              },
            }
          : {}),
      };
      if (!p.rows.length) return { ...c, parse };
      const model = {
        rows: p.rows,
        merges: p.merges ?? [],
        aligns: p.aligns ?? [],
        header: c.header,
        headCount: p.headCount ?? 0,
        override: c.override,
      };
      return {
        ...c,
        parse,
        outputs: {
          latex: T.toLatex(model),
          latexVariant: T.toLatex(model, c.latexOptions),
          md: T.toMarkdown(model),
          html: T.toHtml(model),
          csv: T.toCsv(model),
          tsv: T.toTsv(model),
          json: T.toJson(model),
        },
      };
    });
  }, cases);

  const pasteCases: PasteCase[] = [];
  const add = (
    name: string,
    plain: string,
    html: string,
    whole = true,
    mode: 'auto' | 'tab' = 'auto',
  ) => pasteCases.push({ name, plain, html, whole, mode });
  for (const c of chromeCopies) {
    add(`chrome: ${c.name}`, c.text, c.html);
    add(`chrome, HTML only: ${c.name}`, '', c.html);
  }
  add('spreadsheet', MERGED_TEXT, MERGED_HTML);
  add('spreadsheet, CRLF', MERGED_TEXT.replace(/\n/g, '\r\n'), MERGED_HTML);
  add('spreadsheet, partial paste', MERGED_TEXT, MERGED_HTML, false);
  add('spreadsheet, tab mode', MERGED_TEXT, MERGED_HTML, true, 'tab');
  add('spreadsheet, text differs', MERGED_TEXT.replace('North', 'Nord'), MERGED_HTML);
  add('HTML only', '', MERGED_HTML);
  add('HTML only, partial', '', MERGED_HTML, false);
  add('two tables', MERGED_TEXT, MERGED_HTML + '<table><tr><td>2</td></tr></table>');
  add('table and text', MERGED_TEXT, '<p>hello</p>' + MERGED_HTML);
  add(
    'excel spill and merge',
    'Long\t\t\nA\tB\tC\nM\t\tz\n',
    '<table><tr><td colspan="3" style="mso-ignore:colspan">Long</td></tr><tr><td>A</td><td>B</td><td>C</td></tr>' +
      '<tr><td colspan="2">M</td><td>z</td></tr></table>',
  );
  add(
    'too many columns',
    'a\tb\n',
    '<table><tr>' +
      '<td colspan="1000">w</td>'.repeat(17) +
      '</tr><tr><td colspan="2">m</td></tr></table>',
  );
  for (let i = 0; pasteCases.length < 56; i++) {
    const html = randomTable();
    const kind = pick(['tsv', 'web', 'mutated', 'empty']);
    pasteCases.push({
      name: `random ${i} (${kind})`,
      plain: kind,
      html,
      whole: chance(0.85),
      mode: chance(0.85) ? 'auto' : 'tab',
    });
  }

  const paste = await page.evaluate(
    ({ list, code }) => {
      const T = window.TableCore;
      const LP = new Function(
        'TableCore',
        `${code}; return { htmlTableCells, sameContent, webText };`,
      )(T) as {
        htmlTableCells(
          html: string,
        ): { rows: unknown; header: unknown; opts: unknown; caption: string } | null;
        sameContent(grid: unknown, plain: string, caption: string): boolean;
        webText(grid: unknown): string;
      };
      const view = (g: Record<string, unknown> | null) =>
        g && {
          rows: g.rows,
          merges: g.merges,
          header: g.header ?? null,
          headCount: (g.headCount as number) || 0,
        };
      return list.map((c) => {
        const parsed = LP.htmlTableCells(c.html);
        let grid: Record<string, unknown> | null = null;
        let note = '';
        if (parsed) {
          try {
            grid = T.fromCells(parsed.rows, parsed.header, parsed.opts);
          } catch (e) {
            if ((e as { userMessage?: boolean }).userMessage)
              note = 'too-big: ' + (e as Error).message;
          }
        }
        // Random cases name the kind of plain text to make from the table.
        let plain = c.plain;
        if (c.name.startsWith('random')) {
          const rows = (grid?.rows as string[][] | undefined) ?? [];
          plain =
            c.plain === 'tsv'
              ? T.toTsv({ rows, merges: [] })
              : c.plain === 'web' && grid
                ? LP.webText(grid)
                : c.plain === 'mutated'
                  ? T.toTsv({ rows, merges: [] }).replace(/\t/, '')
                  : '';
        }
        const decision = { note, rich: null as unknown, insert: null as string | null };
        if (grid) {
          if (!plain) {
            if ((grid.merges as unknown[]).length && c.whole && c.mode === 'auto')
              decision.rich = view(grid);
            decision.insert = T.toTsv({ rows: grid.rows as string[][], merges: [] }).replace(
              /\n$/,
              '',
            );
          } else if ((grid.merges as unknown[]).length) {
            if (!c.whole) decision.note = 'partial';
            else if (c.mode !== 'auto') decision.note = 'mode';
            else if (!LP.sameContent(grid, plain, parsed?.caption ?? ''))
              decision.note = 'mismatch';
            else decision.rich = view(grid);
          }
        }
        return { ...c, plain, decision };
      });
    },
    { list: pasteCases, code: pasteCode },
  );

  const version = browser.version();
  await browser.close();
  writeGolden('table-corpus/text.json', jsonText({ legacyCommit: LEGACY_COMMIT, cases: text }));
  writeGolden('table-corpus/paste.json', jsonText({ legacyCommit: LEGACY_COMMIT, cases: paste }));
  writeGolden(
    'table-corpus/chrome-copies.json',
    jsonText({ browser: `Chromium ${version}`, copies: chromeCopies }),
  );
  console.log(
    `${text.length} text cases, ${paste.length} paste cases, ${chromeCopies.length} Chrome copies`,
  );
}

await main();
