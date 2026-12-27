// Line by line comparison of two texts, with the changed words or characters in each changed
// line, and the unified diff (.patch) of the exact texts. Runs in a worker (jsdiff-worker.ts) and,
// where workers are not available, on the page.
import {
  createTwoFilesPatch,
  diffArrays,
  diffChars,
  diffWordsWithSpace,
  FILE_HEADERS_ONLY,
  type ChangeObject,
} from 'diff';
import { lineEndings, normalize, splitLines, type LineEndings } from './text';

export type InlineMode = 'words' | 'chars' | 'none';

export interface CompareOptions {
  ignoreWhitespace: boolean;
  ignoreCase: boolean;
  ignoreBlankLines: boolean;
  inline: InlineMode;
  /** Give up on the line comparison after this many milliseconds. No limit when left out. */
  timeout?: number;
}

/** Plain and highlighted pieces of a changed line. */
export type Pieces = [text: string, highlighted: boolean][];

/** The pieces of a changed line and the line it is paired with. */
export interface Pair {
  a: Pieces;
  b: Pieces;
}

/** Unchanged lines: `len` lines from line `a` of the original and line `b` of the changed text. */
export interface EqualBlock {
  type: 'eq';
  a: number;
  b: number;
  len: number;
}

/**
 * A change: `aLen` lines of the original from line `a` replaced by `bLen` lines of the changed
 * text from line `b`. `pairs[i]` holds the highlighted pieces of the i-th line on both sides, or
 * null when the whole lines are marked. `ignored` changes touch only blank lines and are left
 * out under "ignore blank lines".
 */
export interface ChangeBlock {
  type: 'chg';
  a: number;
  b: number;
  aLen: number;
  bLen: number;
  ignored: boolean;
  pairs: (Pair | null)[];
}

export type Block = EqualBlock | ChangeBlock;

export interface Stats {
  changes: number;
  removed: number;
  added: number;
  /** Changes left out because they touch only blank lines. */
  ignored: number;
  /** Line pairs marked as a whole because they were too long or highlighting ran out of time. */
  inlineSkipped: number;
}

export interface Model {
  blocks: Block[];
  stats: Stats;
  aCount: number;
  bCount: number;
  eolA: boolean;
  eolB: boolean;
  /** Byte for byte, line endings and byte order mark included. */
  identical: boolean;
  /** The texts differ at most in line endings or a byte order mark. */
  sameText: boolean;
  /** As `sameText`, also allowing a difference in the final line break. */
  sameButFinalBreak: boolean;
  endingsA: LineEndings;
  endingsB: LineEndings;
  bomA: boolean;
  bomB: boolean;
}

export type CompareResult = Model | { timedOut: true };

/**
 * Highlighting within lines has a time budget for the whole comparison, and a smaller one for
 * each pair of lines. Past the budget, and for very long lines, changed lines are marked as a
 * whole. Character diffs are much slower than word diffs on long lines, so their length limit
 * is lower.
 */
export const INLINE_BUDGET_MS = 1500;
export const INLINE_PAIR_MS = 300;
export const MAX_INLINE_CHARS = { chars: 4000, words: 20000 } as const;

/** Lines with less than this share of their text in common are marked as a whole. */
const MIN_COMMON = 0.35;

function lineKey(line: string, o: CompareOptions): string {
  let key = line;
  if (o.ignoreWhitespace) key = key.replace(/\s+/g, '');
  if (o.ignoreCase) key = key.toLowerCase();
  return key;
}

function isBlank(line: string): boolean {
  return line.trim() === '';
}

function pushPiece(list: Pieces, text: string, highlighted: boolean) {
  if (!text) return;
  const last = list[list.length - 1];
  if (last && last[1] === highlighted) last[0] += text;
  else list.push([text, highlighted]);
}

/**
 * The changed words or characters of a pair of lines. Returns null when the lines have too
 * little in common for highlighting to help, and 'skipped' when a line is too long or the time
 * is up. Each side's pieces are cut from its own line by position, so with "ignore case" each
 * keeps its own capitalization.
 */
export function inlinePieces(
  x: string,
  y: string,
  o: CompareOptions,
  deadline: number,
  now: () => number = Date.now,
): Pair | null | 'skipped' {
  if (o.inline === 'none') return null;
  const left = deadline - now();
  if (x.length + y.length > MAX_INLINE_CHARS[o.inline] || left <= 0) return 'skipped';
  const options = { ignoreCase: o.ignoreCase, timeout: Math.min(left, INLINE_PAIR_MS) };
  const parts: ChangeObject<string>[] | undefined =
    o.inline === 'chars' ? diffChars(x, y, options) : diffWordsWithSpace(x, y, options);
  if (!parts) return 'skipped';
  let same = 0;
  for (const p of parts) if (!p.added && !p.removed) same += p.value.length;
  if (same < MIN_COMMON * Math.max(x.length, y.length)) return null;
  const a: Pieces = [];
  const b: Pieces = [];
  let ia = 0;
  let ib = 0;
  for (const p of parts) {
    const n = p.value.length;
    if (p.removed) {
      pushPiece(a, x.slice(ia, ia + n), true);
      ia += n;
    } else if (p.added) {
      pushPiece(b, y.slice(ib, ib + n), true);
      ib += n;
    } else {
      pushPiece(a, x.slice(ia, ia + n), false);
      pushPiece(b, y.slice(ib, ib + n), false);
      ia += n;
      ib += n;
    }
  }
  if (ia < x.length) pushPiece(a, x.slice(ia), false);
  if (ib < y.length) pushPiece(b, y.slice(ib), false);
  return { a, b };
}

/** Compares two texts line by line. */
export function compare(
  aText: string,
  bText: string,
  o: CompareOptions,
  now: () => number = Date.now,
): CompareResult {
  const A = splitLines(aText);
  const B = splitLines(bText);
  const a = A.lines;
  const b = B.lines;
  const ka = a.map((line) => lineKey(line, o));
  const kb = b.map((line) => lineKey(line, o));

  // The common start and end are cheap to find and make most comparisons much faster.
  const n = Math.min(ka.length, kb.length);
  let pre = 0;
  let suf = 0;
  while (pre < n && ka[pre] === kb[pre]) pre++;
  while (suf < n - pre && ka[ka.length - 1 - suf] === kb[kb.length - 1 - suf]) suf++;
  const midA = ka.slice(pre, ka.length - suf);
  const midB = kb.slice(pre, kb.length - suf);

  // A line found on one side only can never match, so it is left out of the line diff, which
  // slows down quadratically on very different texts.
  const inA = new Set(midA);
  const inB = new Set(midB);
  const idxA: number[] = [];
  const idxB: number[] = [];
  midA.forEach((key, i) => inB.has(key) && idxA.push(i));
  midB.forEach((key, i) => inA.has(key) && idxB.push(i));
  const matches: [number, number][] = [];
  if (idxA.length && idxB.length) {
    const keysA = idxA.map((j) => midA[j] as string);
    const keysB = idxB.map((j) => midB[j] as string);
    const parts =
      o.timeout === undefined
        ? diffArrays(keysA, keysB)
        : diffArrays(keysA, keysB, { timeout: o.timeout });
    if (!parts) return { timedOut: true };
    let x = 0;
    let y = 0;
    for (const p of parts) {
      const len = p.value.length;
      if (p.added) y += len;
      else if (p.removed) x += len;
      else {
        for (let k = 0; k < len; k++) matches.push([idxA[x + k] as number, idxB[y + k] as number]);
        x += len;
        y += len;
      }
    }
  }

  // Matched lines become unchanged blocks; whatever lies between two matches is a change.
  const blocks: Block[] = [];
  let pa = 0;
  let pb = 0;
  const pushEq = (atA: number, atB: number, len: number) => {
    if (!len) return;
    const last = blocks[blocks.length - 1];
    if (last?.type === 'eq') last.len += len;
    else blocks.push({ type: 'eq', a: atA, b: atB, len });
  };
  const pushChg = (toA: number, toB: number) => {
    if (toA > pa || toB > pb) {
      blocks.push({
        type: 'chg',
        a: pre + pa,
        b: pre + pb,
        aLen: toA - pa,
        bLen: toB - pb,
        ignored: false,
        pairs: [],
      });
    }
  };
  pushEq(0, 0, pre);
  for (const [ma, mb] of matches) {
    pushChg(ma, mb);
    pushEq(pre + ma, pre + mb, 1);
    pa = ma + 1;
    pb = mb + 1;
  }
  pushChg(midA.length, midB.length);
  pushEq(pre + midA.length, pre + midB.length, suf);

  const stats: Stats = { changes: 0, removed: 0, added: 0, ignored: 0, inlineSkipped: 0 };
  const deadline = now() + INLINE_BUDGET_MS;
  for (const bl of blocks) {
    if (bl.type !== 'chg') continue;
    const la = a.slice(bl.a, bl.a + bl.aLen);
    const lb = b.slice(bl.b, bl.b + bl.bLen);
    bl.ignored = o.ignoreBlankLines && la.every(isBlank) && lb.every(isBlank);
    if (bl.ignored) {
      stats.ignored++;
      continue;
    }
    stats.changes++;
    stats.removed += bl.aLen;
    stats.added += bl.bLen;
    for (let i = 0; i < Math.min(bl.aLen, bl.bLen); i++) {
      const pair = inlinePieces(la[i] as string, lb[i] as string, o, deadline, now);
      if (pair === 'skipped') stats.inlineSkipped++;
      bl.pairs.push(pair === 'skipped' ? null : pair);
    }
  }
  const na = normalize(aText);
  const nb = normalize(bText);
  return {
    blocks,
    stats,
    aCount: a.length,
    bCount: b.length,
    eolA: A.eol,
    eolB: B.eol,
    identical: aText === bText,
    sameText: na === nb,
    sameButFinalBreak: na.replace(/\n$/, '') === nb.replace(/\n$/, ''),
    endingsA: lineEndings(aText),
    endingsB: lineEndings(bText),
    bomA: aText.charCodeAt(0) === 0xfeff,
    bomB: bText.charCodeAt(0) === 0xfeff,
  };
}

/**
 * A unified diff of the exact texts, line endings and byte order mark included, with three
 * lines of context. The ignore options do not apply, so the patch applies cleanly to the
 * original files.
 */
export function makePatch(aText: string, bText: string, aName: string, bName: string): string {
  return createTwoFilesPatch(aName, bName, aText, bText, '', '', {
    context: 3,
    headerOptions: FILE_HEADERS_ONLY,
  });
}
