// The page's state: the input, the settings, the pasted table with merged cells, and the
// guesses taken from the input. Updating it reads the input and gives the model and the info
// line. Nothing here touches the page, so the whole flow can be tested.

import { DEFAULT_TEX, OUTPUT_TABS, type OutputTab, type TexSettings } from './convert';
import { cleanMerges, TableTooBig, type Align, type Merge, type TableModel } from './grid';
import type { HtmlGrid, PasteDecision } from './clipboard-html';
import { FORMAT_NAMES, INPUT_MODES, parse, type InputMode, type ParseResult } from './parse';

export const STORAGE_TOOL = 'table';

export const EXAMPLE = [
  'Model\tParameters (M)\tAccuracy (%)\tNotes',
  'Baseline\t12\t71.4\tno augmentation',
  'Wide_v2\t48.5\t78.92\tuses 50% more data & mixup',
  'Small\t3.2\t-0.5\tregression vs. #2',
  'Ensemble\t\t81.0\t"best", but slow',
].join('\n');

/** A table pasted with merged cells, used while the input holds exactly `text`. */
export interface Rich {
  text: string;
  rows: string[][];
  merges: Merge[];
  header: boolean | null;
  headCount: number;
}

interface OptionGuess {
  style: 'booktabs' | 'grid' | null;
  si: boolean;
  float: boolean;
  caption: string;
  label: string;
}

export interface Session {
  text: string;
  mode: InputMode;
  header: boolean;
  tab: OutputTab;
  /** Alignment per column chosen by clicking; reset when the columns change. */
  override: (Align | null)[];
  /** Column count and first row, to tell when a different table arrived. */
  signature: string;
  tex: TexSettings;
  rich: Rich | null;
  /** The pasted table's merged cells were dropped because its text was edited. */
  richDropped: boolean;
  /** Why a paste's merged cells were not used. */
  pasteNote: string;
  /**
   * A table just arrived (pasted over the whole input, opened, the example): guesses from the
   * input apply in full at the next update.
   */
  arrived: boolean;
  /** The next update is the first after loading: the saved settings win over guesses. */
  restoring: boolean;
  lastHeaderGuess: string | null;
  lastOptionGuess: OptionGuess | null;
}

export interface InfoPart {
  text: string;
  warn?: boolean;
}

export interface View {
  /** The parsed input; null after an error. */
  result: ParseResult | null;
  /** The info line, in parts. */
  info: InfoPart[];
}

export function exampleSession(): Session {
  return {
    text: EXAMPLE,
    mode: 'auto',
    header: true,
    tab: 'latex',
    override: [],
    signature: '',
    tex: { ...DEFAULT_TEX },
    rich: null,
    richDropped: false,
    pasteNote: '',
    arrived: false,
    restoring: true,
    lastHeaderGuess: null,
    lastOptionGuess: null,
  };
}

// ---------- saved state ----------

/** What is kept in localStorage under `quick-tools:table`. */
export interface SavedState {
  text: string;
  mode: InputMode;
  header: boolean;
  tab: OutputTab;
  override: (Align | null)[];
  signature: string;
  rich: { rows: string[][]; merges: Merge[]; header: boolean | null; headCount: number } | null;
  tex: TexSettings;
}

export function toSaved(s: Session): SavedState {
  return {
    text: s.text,
    mode: s.mode,
    header: s.header,
    tab: s.tab,
    override: s.override,
    signature: s.signature,
    rich: s.rich && {
      rows: s.rich.rows,
      merges: s.rich.merges,
      header: s.rich.header,
      headCount: s.rich.headCount,
    },
    tex: { ...s.tex },
  };
}

/**
 * Versions of the saved state to try in turn when storage is full: everything, then without the
 * pasted table, then the settings alone, so a reload never brings back an older table.
 */
export function savedCandidates(s: Session): SavedState[] {
  const full = toSaved(s);
  return [full, { ...full, rich: null }, { ...full, rich: null, text: '', signature: '' }];
}

function isInt(n: unknown, min: number, max: number): n is number {
  return typeof n === 'number' && Math.floor(n) === n && n >= min && n <= max;
}

/** A stored pasted table, if well formed: rectangular rows of text and merges inside them. */
export function validRich(r: unknown): r is SavedState['rich'] & object {
  if (!r || typeof r !== 'object') return false;
  const v = r as Record<string, unknown>;
  if (!Array.isArray(v.rows) || !v.rows.length || !Array.isArray(v.merges)) return false;
  const rows = v.rows as unknown[];
  const w = Array.isArray(rows[0]) ? (rows[0] as unknown[]).length : -1;
  const h = rows.length;
  if (
    w < 1 ||
    !rows.every(
      (row) => Array.isArray(row) && row.length === w && row.every((c) => typeof c === 'string'),
    )
  )
    return false;
  return (
    (v.merges as unknown[]).every((m) => {
      if (!m || typeof m !== 'object') return false;
      const g = m as Record<string, unknown>;
      return (
        isInt(g.r, 0, h - 1) &&
        isInt(g.c, 0, w - 1) &&
        isInt(g.rs, 1, h - (g.r as number)) &&
        isInt(g.cs, 1, w - (g.c as number))
      );
    }) &&
    (v.header == null || typeof v.header === 'boolean') &&
    (v.headCount == null || isInt(v.headCount, 0, h))
  );
}

/** The session from a stored value, as the page before the port read it; undefined for none. */
export function parseSaved(value: unknown): Session | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const s = value as Record<string, unknown>;
  const session = exampleSession();
  session.text = typeof s.text === 'string' ? s.text : '';
  if (INPUT_MODES.includes(s.mode as InputMode)) session.mode = s.mode as InputMode;
  session.header = s.header !== false;
  if (OUTPUT_TABS.some((t) => t.value === s.tab)) session.tab = s.tab as OutputTab;
  if (Array.isArray(s.override))
    session.override = (s.override as unknown[]).map((a) =>
      a === 'l' || a === 'c' || a === 'r' ? a : null,
    );
  session.signature = typeof s.signature === 'string' ? s.signature : '';
  if (validRich(s.rich)) {
    const r = s.rich as Record<string, unknown> & NonNullable<SavedState['rich']>;
    session.rich = {
      text: session.text,
      rows: r.rows,
      merges: r.merges,
      header: r.header == null ? null : r.header,
      headCount: r.headCount || 0,
    };
  }
  const t = s.tex && typeof s.tex === 'object' ? (s.tex as Record<string, unknown>) : {};
  session.tex = {
    style: t.style === 'booktabs' || t.style === 'grid' ? t.style : DEFAULT_TEX.style,
    escape: t.escape !== false,
    si: !!t.si,
    float: !!t.float,
    caption: typeof t.caption === 'string' ? t.caption : '',
    label: typeof t.label === 'string' ? t.label : '',
  };
  return session;
}

// ---------- events ----------

/** A new table replaces the input: earlier paste state goes, and guesses from it apply. */
export function newTable(s: Session): Session {
  return { ...s, rich: null, richDropped: false, pasteNote: '', arrived: true };
}

/** The input changed by typing or pasting; `paste` is what the paste event decided, if any. */
export function inputChanged(
  s: Session,
  text: string,
  paste: (PasteDecision & { whole: boolean }) | null,
): Session {
  let next: Session = { ...s, text };
  if (paste) {
    if (paste.whole) next = newTable(next);
    if (paste.note) next.pasteNote = paste.note;
    if (paste.rich) {
      next.rich = richFrom(paste.rich, text);
      next.richDropped = false;
    }
  } else next.pasteNote = ''; // a note about a paste goes once the text is edited
  return next;
}

function richFrom(g: HtmlGrid, text: string): Rich {
  return { text, rows: g.rows, merges: g.merges, header: g.header, headCount: g.headCount || 0 };
}

// ---------- update ----------

function currentParse(s: Session): ParseResult {
  if (s.rich && s.mode === 'auto') {
    if (s.rich.text === s.text) {
      const r = s.rich;
      return {
        rows: r.rows,
        merges: cleanMerges(r.merges, r.rows.length, r.rows[0]?.length ?? 0),
        aligns: [],
        header: r.header,
        headCount: r.headCount || 0,
        format: 'html',
        ragged: false,
      };
    }
    s.rich = null;
    s.richDropped = true; // noted until the next table arrives
  }
  return parse(s.text, s.mode);
}

/** Reads the input and applies what it says. Returns the new session and what to show. */
export function update(prev: Session): { session: Session; view: View } {
  const s: Session = { ...prev };
  let res: ParseResult;
  try {
    res = currentParse(s);
  } catch (err) {
    // Keep nothing stale on screen: say what went wrong and clear the result.
    s.arrived = false;
    s.restoring = false;
    const text =
      err instanceof TableTooBig
        ? err.message
        : `Couldn’t read this table (${err instanceof Error ? err.message : String(err)}).`;
    return { session: s, view: { result: null, info: [{ text, warn: true }] } };
  }
  const first = res.rows[0];
  const sig = first ? first.length + '\u0000' + first.join('\u0000') : '';
  if (sig !== s.signature) {
    s.override = [];
    s.signature = sig;
  }
  // Header: Markdown always has one in Auto-detect. LaTeX and pasted HTML say so too; that
  // guess applies when the table arrives or the guess itself changes, and the checkbox wins
  // otherwise. On a reload the saved settings win.
  if (res.format === 'md' && s.mode === 'auto' && res.header != null) s.header = res.header;
  else if ((res.format === 'latex' || res.format === 'html') && res.header != null) {
    const hg = res.format + ':' + String(res.header);
    if (!s.restoring && (s.arrived || hg !== s.lastHeaderGuess)) s.header = res.header;
    s.lastHeaderGuess = hg;
  }
  // A LaTeX table sets the options it was written with, so the page's own output converts back
  // unchanged: each one when the table arrives, or when what the input says about it changes
  // (editing \caption{…} there updates the caption, not the style).
  let tookOptions = false;
  const took: string[] = [];
  const whole = s.arrived;
  const lx = res.latex;
  if (res.format === 'latex' && res.rows.length && lx) {
    const guess: OptionGuess = {
      style: lx.style,
      si: lx.siunitx,
      float: lx.float,
      caption: lx.caption ?? '',
      label: lx.label ?? '',
    };
    const last = s.lastOptionGuess;
    const tex = { ...s.tex };
    // When the text first becomes LaTeX by editing, only what it states (a caption, a float…)
    // is taken: options it is silent about stay as they are.
    const take = (k: keyof OptionGuess, name: string) => {
      if (s.restoring || !(s.arrived || (last ? guess[k] !== last[k] : guess[k]))) return false;
      took.push(name);
      tookOptions = true;
      return true;
    };
    if (guess.style && take('style', 'style')) tex.style = guess.style;
    if (take('si', 'siunitx')) tex.si = guess.si;
    if (take('float', 'table float')) tex.float = guess.float;
    if (take('caption', 'caption')) tex.caption = guess.caption;
    if (take('label', 'label')) tex.label = guess.label;
    s.tex = tex;
    s.lastOptionGuess = guess;
  } else s.lastOptionGuess = null; // the next time the text becomes LaTeX counts as the first
  s.arrived = false;
  s.restoring = false;

  const info: InfoPart[] = [];
  if (first) {
    const w = first.length;
    const h = res.rows.length;
    const merges = res.merges.length;
    info.push({
      text: `${s.mode === 'auto' && res.format !== 'html' ? 'Detected: ' : ''}${res.format ? FORMAT_NAMES[res.format] : ''} · ${h} ${h === 1 ? 'row' : 'rows'} × ${w} ${w === 1 ? 'column' : 'columns'}`,
    });
    if (merges) info.push({ text: `${merges} ${merges === 1 ? 'merged cell' : 'merged cells'}` });
    if (res.ragged)
      info.push({ text: 'Some rows were shorter, so empty cells were added.', warn: true });
    if (res.format === 'latex' && lx?.macros.length) {
      const names = lx.macros.slice(0, 4).map((m) => '\\' + m);
      info.push({
        text: `Other LaTeX commands were kept as text: ${names.join(', ')}${lx.macros.length > 4 ? ', …' : ''} (the LaTeX output escapes them while “Escape special characters” is on).`,
      });
    }
    if (tookOptions)
      info.push({
        text: whole
          ? `LaTeX options${lx?.float ? ', caption and label' : ''} set from the input.`
          : `LaTeX ${took.join(', ')} set from the input.`,
      });
    if (w === 1 && h > 1 && s.mode === 'auto')
      info.push({ text: 'Only one column found. Pick the format by hand if that’s wrong.' });
  } else if (s.text.trim() && res.format === 'latex') {
    info.push({
      text: 'No LaTeX table found: it needs \\begin{tabular} (or tabular*, tabularx, longtable, array) and its \\end.',
    });
  }
  if (s.pasteNote) info.push({ text: s.pasteNote, warn: true });
  if (s.richDropped && s.text.trim())
    info.push({
      text: 'The merged cells of the pasted table were dropped because the text was edited. Select all and paste it again to keep them.',
      warn: true,
    });
  return { session: s, view: { result: res, info } };
}

/** The model the outputs and the preview read. */
export function modelOf(s: Pick<Session, 'header' | 'override'>, view: View): TableModel {
  const res = view.result;
  return {
    rows: res?.rows ?? [],
    merges: res?.merges ?? [],
    aligns: res?.aligns ?? [],
    header: s.header,
    headCount: res?.headCount ?? 0,
    override: s.override,
  };
}

/** The override after clicking column `c`'s button: left, center, right, left… */
export function cycleAlign(
  override: readonly (Align | null)[],
  c: number,
  current: Align,
): (Align | null)[] {
  const next = [...override];
  while (next.length < c) next.push(null);
  next[c] = current === 'l' ? 'c' : current === 'c' ? 'r' : 'l';
  return next;
}
