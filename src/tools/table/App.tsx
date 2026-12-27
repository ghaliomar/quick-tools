import type { TargetedClipboardEvent, TargetedDragEvent, TargetedKeyboardEvent } from 'preact';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { copyText } from '../../shared/clipboard';
import { downloadText } from '../../shared/download';
import { looksBinary, readText, stripBom } from '../../shared/files';
import { loadState, saveFirstFitting, storageKey } from '../../shared/storage';
import {
  Button,
  CheckboxField,
  droppedFiles,
  FileDrop,
  matchesAccept,
  PageShell,
  SelectField,
  TabPanel,
  TabRow,
  TextAreaField,
  TextField,
  Toast,
  useToast,
  type SelectOption,
} from '../../ui';
import { readPaste, type PasteDecision } from './clipboard-html';
import {
  boxText,
  convert,
  OUTPUT_TABS,
  tabInfo,
  type OutputTab,
  type TexSettings,
} from './convert';
import type { Align } from './grid';
import meta from './meta';
import type { InputMode } from './parse';
import { FORMAT_NAMES } from './parse';
import { Preview } from './Preview';
import {
  cycleAlign,
  EXAMPLE,
  exampleSession,
  inputChanged,
  modelOf,
  newTable,
  parseSaved,
  savedCandidates,
  STORAGE_TOOL,
  update,
  type Session,
  type View,
} from './state';
import './table.css';

const KEY = storageKey(STORAGE_TOOL);
const PANEL_ID = 'table-output';

const ACCEPT = [
  '.csv',
  '.tsv',
  '.tab',
  '.txt',
  '.md',
  '.markdown',
  '.tex',
  'text/csv',
  'text/tab-separated-values',
  'text/plain',
  'text/markdown',
  'application/x-tex',
  'text/x-tex',
];
const SPREADSHEET = /\.(xlsx|xlsm|xls|ods|numbers)$/i;

const MODE_OPTIONS: readonly SelectOption<InputMode>[] = [
  { value: 'auto', label: 'Auto-detect' },
  { value: 'tab', label: FORMAT_NAMES.tab },
  { value: 'comma', label: FORMAT_NAMES.comma },
  { value: 'semicolon', label: FORMAT_NAMES.semicolon },
  { value: 'pipe', label: FORMAT_NAMES.pipe },
  { value: 'md', label: FORMAT_NAMES.md },
  { value: 'latex', label: FORMAT_NAMES.latex },
];

const STYLE_OPTIONS: readonly SelectOption<TexSettings['style']>[] = [
  { value: 'booktabs', label: 'booktabs rules' },
  { value: 'grid', label: 'Full grid' },
];

type Pending = PasteDecision & { whole: boolean };

function start(): { session: Session; view: View } {
  const saved = loadState<Session | undefined>(KEY, undefined, parseSaved);
  return update(saved ?? exampleSession());
}

function save(session: Session) {
  saveFirstFitting(KEY, savedCandidates(session));
}

/** Grows the output box to show the whole result, up to most of the screen. */
function fitOutput(box: HTMLTextAreaElement) {
  const max = Math.max(240, Math.round(window.innerHeight * 0.75));
  // Hundreds of lines are surely taller than that, and measuring a long text takes a while.
  let lines = 0;
  for (let i = -1; lines < 300 && (i = box.value.indexOf('\n', i + 1)) >= 0; lines++);
  if (lines >= 300) {
    box.style.height = `${max}px`;
    return;
  }
  box.style.height = 'auto';
  box.style.height = `${Math.min(box.scrollHeight + 2, max)}px`;
}

export function App() {
  const toast = useToast();
  const [initial] = useState(start);
  const sessionRef = useRef<Session>(initial.session);
  const [session, setSession] = useState(initial.session);
  const [view, setView] = useState(initial.view);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pending = useRef<Pending | null>(null);
  /** Escape was pressed in the input: the next Tab moves focus on. */
  const tabLeaves = useRef(false);
  const opened = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const outputRef = useRef<HTMLTextAreaElement>(null);
  const [dragging, setDragging] = useState(false);

  /** Keeps a session that needs no new reading of the input (settings for the output). */
  const keep = useCallback((next: Session) => {
    sessionRef.current = next;
    setSession(next);
    save(next);
  }, []);

  /** Reads the input again and shows the result. */
  const refresh = (next: Session = sessionRef.current) => {
    clearTimeout(timer.current);
    const r = update(next);
    sessionRef.current = r.session;
    setSession(r.session);
    setView(r.view);
    save(r.session);
  };

  useEffect(() => {
    save(initial.session);
    return () => clearTimeout(timer.current);
  }, [initial]);

  // Typing changes only the text; the model and output change when the input is read again.
  const { header, override, tab: tabValue, tex: texValue } = session;
  const model = useMemo(() => modelOf({ header, override }, view), [view, header, override]);
  const out = useMemo(() => convert(model, tabValue, texValue), [model, tabValue, texValue]);
  const box = useMemo(() => boxText(out.text), [out]);
  const note = [out.note, box.note].filter(Boolean).join(' ');
  const outText = useRef(out.text);
  outText.current = out.text;
  const partial = useRef(box.partial);
  partial.current = box.partial;

  useLayoutEffect(() => {
    if (outputRef.current) fitOutput(outputRef.current);
  }, [box.shown]);

  // Selecting the whole cut-short box and copying gives the whole output, not the part shown.
  useEffect(() => {
    const el = outputRef.current;
    if (!el) return;
    const onCopy = (event: ClipboardEvent) => {
      if (!partial.current || !event.clipboardData) return;
      if (el.selectionStart !== 0 || el.selectionEnd !== el.value.length) return;
      event.preventDefault();
      event.clipboardData.setData('text/plain', outText.current);
      toast.show('Copied the whole output');
    };
    el.addEventListener('copy', onCopy);
    return () => el.removeEventListener('copy', onCopy);
  }, [toast.show]);

  const onInput = (text: string) => {
    tabLeaves.current = false;
    const paste = pending.current;
    pending.current = null;
    const next = inputChanged(sessionRef.current, text, paste);
    sessionRef.current = next;
    setSession(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => refresh(), text.length > 200000 ? 300 : 80);
  };

  // A paste is handled in two steps: the paste event decides what it means (a new table?
  // merged cells to keep? a note?), and the input event that follows, if the paste changed the
  // text at all, puts that into effect.
  const onPaste = (event: TargetedClipboardEvent<HTMLTextAreaElement>) => {
    const el = event.currentTarget;
    const whole =
      el.value === '' || (el.selectionStart === 0 && el.selectionEnd === el.value.length);
    const cd = event.clipboardData;
    // Without clipboard data the paste still counts: one over the whole input is a new table.
    const decision: Pending = cd
      ? {
          ...readPaste({
            plain: cd.getData('text/plain'),
            html: cd.getData('text/html'),
            whole,
            mode: sessionRef.current.mode,
          }),
          whole,
        }
      : { note: '', rich: null, insert: null, whole };
    pending.current = decision;
    // Nothing was inserted: the paste means nothing.
    setTimeout(() => {
      if (pending.current === decision) pending.current = null;
    }, 0);
    if (decision.cancel) {
      // Nothing the page can paste: keep the input and say why.
      event.preventDefault();
      pending.current = null;
      refresh({ ...sessionRef.current, pasteNote: decision.note });
      return;
    }
    if (decision.insert !== null) {
      // HTML only: the page pastes the table's text itself.
      event.preventDefault();
      el.setRangeText(decision.insert, el.selectionStart, el.selectionEnd, 'end');
      onInput(el.value);
    }
  };

  // Tab types a tab character, so tab-separated tables can be typed by hand. Escape lets the
  // next Tab move focus on instead; typing or coming back to the box turns that off again.
  const onKeyDown = (event: TargetedKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Escape') {
      tabLeaves.current = true;
      return;
    }
    if (event.key !== 'Tab' || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey)
      return;
    if (tabLeaves.current) {
      tabLeaves.current = false;
      return;
    }
    event.preventDefault();
    const el = event.currentTarget;
    // execCommand is deprecated but is the only way to keep the undo history.
    if (document.execCommand('insertText', false, '\t')) return;
    el.setRangeText('\t', el.selectionStart, el.selectionEnd, 'end');
    onInput(el.value);
  };

  const openFile = async (file: File) => {
    if (SPREADSHEET.test(file.name)) {
      toast.show('Spreadsheet files can’t be read here. Copy the cells and paste them instead.');
      return;
    }
    let text: string;
    try {
      text = await readText(file);
    } catch {
      toast.show('Couldn’t read that file');
      return;
    }
    if (looksBinary(text)) {
      toast.show('That file is not text.');
      return;
    }
    refresh({ ...newTable(sessionRef.current), text: stripBom(text) });
  };

  const onFiles = (files: File[]) => {
    opened.current = true;
    queueMicrotask(() => (opened.current = false));
    if (files[0]) void openFile(files[0]);
  };
  // Files of other types are read as text too, unless they are spreadsheets or binary.
  const onReject = (files: File[]) => {
    if (opened.current) return;
    const file = files.find((f) => !matchesAccept(f, ACCEPT));
    if (file) void openFile(file);
  };

  const onDragOver = (event: TargetedDragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    setDragging(true);
  };
  const onDrop = (event: TargetedDragEvent<HTMLDivElement>) => {
    setDragging(false);
    const { files } = droppedFiles(event.dataTransfer);
    if (!files[0]) return;
    event.preventDefault();
    void openFile(files[0]);
  };

  const copy = async () => {
    if (!out.text) {
      toast.show('Nothing to copy');
      return;
    }
    toast.show((await copyText(out.text)) ? 'Copied' : 'Clipboard unavailable');
  };

  const download = () => {
    if (!out.text) {
      toast.show('Nothing to download');
      return;
    }
    const t = tabInfo(session.tab);
    downloadText(out.text, `table.${t.ext}`, t.type);
  };

  const setTex = (change: Partial<TexSettings>) =>
    keep({ ...sessionRef.current, tex: { ...sessionRef.current.tex, ...change } });

  // Stable, so the memoized preview does not render again while the text is typed.
  const onAlign = useCallback(
    (c: number, current: Align) =>
      keep({
        ...sessionRef.current,
        override: cycleAlign(sessionRef.current.override, c, current),
      }),
    [keep],
  );

  const tex = session.tex;
  const tab = tabInfo(session.tab);

  return (
    <PageShell title={meta.name} description={meta.description}>
      <section class="table-section" aria-labelledby="table-input-heading">
        <h2 id="table-input-heading" class="ui-visually-hidden">
          Input
        </h2>
        {/* The input comes first, also for keyboard order and on narrow screens. */}
        <div class="table-input-grid">
          <div class="table-input-main">
            <div
              class={dragging ? 'table-input table-input-drag' : 'table-input'}
              onDragOver={onDragOver}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
            >
              <TextAreaField
                label="Table"
                hint="Cells from a spreadsheet, or a CSV, Markdown or LaTeX table. The Tab key types a tab. Press Esc, then Tab, to move on."
                value={session.text}
                onInput={onInput}
                onPaste={onPaste}
                onKeyDown={onKeyDown}
                onFocus={() => (tabLeaves.current = false)}
                inputRef={inputRef}
                rows={10}
                wrap="off"
                mono
                spellcheck={false}
                autoComplete="off"
              />
            </div>
            <p class="table-info" aria-live="polite">
              {view.info.map((part, i) => (
                <span key={i} class={part.warn ? 'table-warn' : undefined}>
                  {i > 0 ? ' · ' : ''}
                  {part.text}
                </span>
              ))}
            </p>
          </div>
          <section class="table-input-settings" aria-label="Input settings">
            <SelectField
              label="Input format"
              value={session.mode}
              options={MODE_OPTIONS}
              onChange={(mode) => refresh({ ...sessionRef.current, mode, pasteNote: '' })}
            />
            <CheckboxField
              label="First row is a header"
              checked={session.header}
              onChange={(header) => refresh({ ...sessionRef.current, header })}
            />
            <FileDrop accept={ACCEPT} onFiles={onFiles} onReject={onReject}>
              or drop a .csv, .tsv, .txt, .md or .tex file here
            </FileDrop>
            <div class="ui-actions">
              <Button
                onClick={() =>
                  refresh({
                    ...newTable(sessionRef.current),
                    text: EXAMPLE,
                    mode: 'auto',
                    header: true,
                  })
                }
              >
                Example
              </Button>
              <Button
                variant="text"
                onClick={() => {
                  refresh({ ...newTable(sessionRef.current), text: '' });
                  inputRef.current?.focus();
                }}
              >
                Clear
              </Button>
            </div>
          </section>
        </div>
      </section>

      <section class="table-section" aria-labelledby="table-preview-heading">
        <h2 id="table-preview-heading">Preview</h2>
        <Preview model={model} showSi={session.tab === 'latex' && tex.si} onAlign={onAlign} />
      </section>

      <section class="table-section" aria-labelledby="table-output-heading">
        <h2 id="table-output-heading">Output</h2>
        <TabRow
          label="Output format"
          tabs={OUTPUT_TABS}
          value={session.tab}
          onChange={(value: OutputTab) => keep({ ...sessionRef.current, tab: value })}
          panelId={PANEL_ID}
        />
        <TabPanel id={PANEL_ID} value={session.tab}>
          {session.tab === 'latex' && (
            <div class="table-latex-options">
              <SelectField
                label="Style"
                value={tex.style}
                options={STYLE_OPTIONS}
                onChange={(style) => setTex({ style })}
              />
              <CheckboxField
                label="Escape special characters"
                hint="Turns & % $ # _ { } ~ ^ \ < > | into commands. Turn it off when cells already hold LaTeX such as $x^2$."
                checked={tex.escape}
                onChange={(escape) => setTex({ escape })}
              />
              <CheckboxField
                label="Align numbers on the decimal point (siunitx)"
                hint="Columns of plain numbers become siunitx S columns."
                checked={tex.si}
                onChange={(si) => setTex({ si })}
              />
              <CheckboxField
                label="Table float"
                checked={tex.float}
                onChange={(float) => setTex({ float })}
              />
              {tex.float && (
                <>
                  <TextField
                    label="Caption"
                    value={tex.caption}
                    onInput={(caption) => setTex({ caption })}
                  />
                  <TextField
                    label="Label"
                    placeholder="tab:results"
                    value={tex.label}
                    onInput={(label) => setTex({ label })}
                    mono
                  />
                </>
              )}
            </div>
          )}
          <TextAreaField
            label={`${tab.label} output`}
            hint={note || undefined}
            value={box.shown}
            onInput={() => undefined}
            inputRef={outputRef}
            readOnly
            mono
            wrap="off"
            spellcheck={false}
            rows={8}
          />
          <div class="ui-actions">
            <Button variant="primary" onClick={() => void copy()}>
              Copy
            </Button>
            <Button onClick={download}>Download</Button>
          </div>
        </TabPanel>
      </section>

      <p class="table-foot">
        The last table and settings are kept in this browser. Spreadsheet files (.xlsx, .ods) can’t
        be opened directly: copy the cells and paste them.
      </p>
      <Toast state={toast} />
    </PageShell>
  );
}
