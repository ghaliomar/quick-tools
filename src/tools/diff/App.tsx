import type { TargetedDragEvent } from 'preact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { copyText } from '../../shared/clipboard';
import { downloadText } from '../../shared/download';
import { decodeText, looksBinary, readBytes } from '../../shared/files';
import { loadState, saveState } from '../../shared/storage';
import {
  Button,
  CheckboxField,
  droppedFiles,
  PageShell,
  SelectField,
  TabPanel,
  TabRow,
  TextAreaField,
  Toast,
  useToast,
} from '../../ui';
import type { Model } from './compare';
import { errorText } from './jobs';
import meta from './meta';
import { patchFileName, patchNames } from './names';
import { sideBySideRows, unifiedRows, type View } from './rows';
import { CANCELLED, Runner } from './runner';
import {
  compareOptions,
  contextLines,
  defaultSettings,
  parseSettings,
  STORAGE_KEY,
  type Context,
  type Settings,
} from './settings';
import { describe } from './summary';
import { SummaryLine, type SummaryStatus as Status } from './SummaryLine';
import { DiffTable, type TableData } from './DiffTable';
import { fileTags, openedFile, sideText, splitLines, type OpenedFile } from './text';
import './diff.css';
// jsdiff is BSD-3-Clause. LICENSE-jsdiff.txt is a copy of its LICENSE file, served with the
// page as a file (no-inline: small assets would otherwise become data: URLs).
import jsdiffLicense from './LICENSE-jsdiff.txt?url&no-inline';

type Side = 'a' | 'b';

interface Pane {
  text: string;
  file: OpenedFile | null;
  name: string;
}

interface Result {
  model: Model;
  linesA: string[];
  linesB: string[];
}

const emptyPane: Pane = { text: '', file: null, name: '' };

const sides = {
  a: {
    label: 'Original',
    placeholder: 'Paste the original text, or drop a file here.',
  },
  b: {
    label: 'Changed',
    placeholder: 'Paste the changed text, or drop a file here.',
  },
} as const;

const inlineOptions = [
  { value: 'words', label: 'Changed words' },
  { value: 'chars', label: 'Changed characters' },
  { value: 'none', label: 'Whole lines only' },
] as const;

const contextOptions = [
  { value: '3', label: '3 lines' },
  { value: '10', label: '10 lines' },
  { value: '25', label: '25 lines' },
  { value: 'all', label: 'All lines' },
] as const;

const viewTabs = [
  { value: 'sbs', label: 'Side by side' },
  { value: 'uni', label: 'Unified' },
] as const;

/** Above this many characters in both boxes, typing waits longer before comparing. */
const LARGE_INPUT = 500_000;
/** The busy line shows once a comparison has run this long. */
const BUSY_DELAY_MS = 500;

const RESULT_PANEL = 'diff-result';

/** True for key presses meant for a field, or that use a modifier. */
function isTyping(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null;
  const tag = target?.tagName.toLowerCase() ?? '';
  return (
    tag === 'textarea' ||
    tag === 'input' ||
    tag === 'select' ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey
  );
}

export function App() {
  const toast = useToast();
  const [panes, setPanes] = useState<Record<Side, Pane>>({ a: emptyPane, b: emptyPane });
  const [settings, setSettings] = useState<Settings>(() =>
    loadState(STORAGE_KEY, defaultSettings(window.innerWidth), parseSettings),
  );
  const [result, setResult] = useState<Result | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [busySeconds, setBusySeconds] = useState<number | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [current, setCurrent] = useState(-1);
  const [dragging, setDragging] = useState<Side | null>(null);

  const runner = useRef(new Runner());
  const latest = useRef({ panes, settings });
  latest.current = { panes, settings };
  const jobSeq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const busyTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const openSide = useRef<Side>('a');
  const dragDepth = useRef(0);
  const boxes = { a: useRef<HTMLTextAreaElement>(null), b: useRef<HTMLTextAreaElement>(null) };
  const table = useRef<HTMLDivElement>(null);
  const summaryLine = useRef<HTMLParagraphElement>(null);
  /** Where focus goes after the next render: the summary, or a row of the table by index. */
  const pendingFocus = useRef<'summary' | number | null>(null);

  const stopBusy = () => {
    for (const t of busyTimers.current) clearTimeout(t);
    busyTimers.current = [];
    setBusySeconds(null);
  };
  const startBusy = () => {
    stopBusy();
    const start = Date.now();
    const show = setTimeout(() => {
      setBusySeconds(0);
      const tick = setInterval(() => setBusySeconds(Math.round((Date.now() - start) / 1000)), 500);
      busyTimers.current.push(tick);
    }, BUSY_DELAY_MS);
    busyTimers.current.push(show);
  };

  const compareNow = () => {
    const { panes, settings } = latest.current;
    const a = sideText(panes.a.text, panes.a.file);
    const b = sideText(panes.b.text, panes.b.file);
    const mine = ++jobSeq.current;
    if (!a && !b) {
      runner.current.cancel();
      stopBusy();
      setResult(null);
      setStatus({ kind: 'idle' });
      return;
    }
    startBusy();
    runner.current.run({ kind: 'compare', a, b, options: compareOptions(settings) }).then(
      (model) => {
        if (mine !== jobSeq.current) return;
        stopBusy();
        if ('timedOut' in model) {
          setResult(null);
          setStatus({ kind: 'timedOut' });
          return;
        }
        setResult({ model, linesA: splitLines(a).lines, linesB: splitLines(b).lines });
        setStatus({ kind: 'idle' });
        setExpanded(new Set());
        setCurrent(-1);
      },
      (error: unknown) => {
        if (error === CANCELLED || mine !== jobSeq.current) return;
        stopBusy();
        setResult(null);
        setStatus({ kind: 'failed', message: errorText(error) });
      },
    );
  };

  /** Compares after `ms`. */
  const schedule = (ms: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(compareNow, ms);
  };
  /** Compares after a pause in typing, longer when both texts together have `size` characters or more. */
  const scheduleTyping = (size: number) => schedule(size > LARGE_INPUT ? 600 : 250);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      for (const t of busyTimers.current) clearTimeout(t);
      runner.current.cancel();
    },
    [],
  );

  const updatePane = (side: Side, pane: Pane) => setPanes((p) => ({ ...p, [side]: pane }));

  const changeSettings = (change: Partial<Settings>, recompare: boolean) => {
    const next = { ...settings, ...change };
    setSettings(next);
    saveState(STORAGE_KEY, next);
    if (recompare) schedule(0);
  };

  const readFile = async (side: Side, file: File) => {
    let text: string;
    try {
      text = decodeText(await readBytes(file));
    } catch {
      toast.show(`Couldn’t read ${file.name}`);
      return;
    }
    if (looksBinary(text)) {
      toast.show(`${file.name} looks like a binary file, so it can’t be compared as text.`);
      return;
    }
    const opened = openedFile(text);
    updatePane(side, { text: opened.shown, file: opened, name: file.name });
    schedule(0);
  };

  const takeFiles = (side: Side, files: File[]) => {
    const [first, second] = files;
    if (first && second) {
      void readFile('a', first);
      void readFile('b', second);
    } else if (first) void readFile(side, first);
  };

  const dragHandlers = (side: Side) => ({
    onDragEnter: (event: TargetedDragEvent<HTMLDivElement>) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      dragDepth.current += 1;
      setDragging(side);
    },
    onDragOver: (event: TargetedDragEvent<HTMLDivElement>) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    },
    onDragLeave: () => {
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(null);
    },
    onDrop: (event: TargetedDragEvent<HTMLDivElement>) => {
      dragDepth.current = 0;
      setDragging(null);
      const { files, folders } = droppedFiles(event.dataTransfer);
      if (files.length === 0 && folders.length === 0) return;
      event.preventDefault();
      if (files.length === 0 && folders[0]) toast.show(`Couldn’t read ${folders[0].name}`);
      takeFiles(side, files);
    },
  });

  const clear = (side: Side) => {
    updatePane(side, emptyPane);
    schedule(0);
    boxes[side].current?.focus();
  };

  const swap = () => {
    setPanes((p) => ({ a: p.b, b: p.a }));
    schedule(0);
  };

  const cancel = () => {
    jobSeq.current++;
    runner.current.cancel();
    stopBusy();
    setResult(null);
    setStatus({ kind: 'cancelled' });
    pendingFocus.current = 'summary';
  };

  const makePatch = () => {
    const { a, b } = latest.current.panes;
    const names = patchNames(a.name, b.name);
    return runner.current.run({
      kind: 'patch',
      a: sideText(a.text, a.file),
      b: sideText(b.text, b.file),
      aName: names.a,
      bName: names.b,
    });
  };
  const patchFailed = (error: unknown) =>
    toast.show(`Couldn’t make the patch: ${errorText(error)}`);
  const copyPatch = () =>
    makePatch().then(async (patch) => {
      toast.show((await copyText(patch)) ? 'Patch copied' : 'Clipboard unavailable');
    }, patchFailed);
  const downloadPatch = () =>
    makePatch().then((patch) => {
      downloadText(patch, patchFileName(panes.a.name, panes.b.name), 'text/x-diff');
    }, patchFailed);

  const view = settings.view;
  const shown = useMemo((): TableData | null => {
    if (!result) return null;
    const input = {
      ...result,
      context: contextLines(settings.context),
      expanded,
    };
    return view === 'sbs'
      ? { view, rows: sideBySideRows(input) }
      : { view, rows: unifiedRows(input) };
  }, [result, view, settings.context, expanded]);
  const changeCount = result?.model.stats.changes ?? 0;

  // Stable, so typing does not redraw the table (DiffTable is memoized).
  const expand = useCallback((id: string, index: number) => {
    pendingFocus.current = index;
    setExpanded((e) => new Set(e).add(id));
  }, []);

  useEffect(() => {
    const target = pendingFocus.current;
    if (target === null) return;
    pendingFocus.current = null;
    const element =
      target === 'summary'
        ? summaryLine.current
        : table.current?.querySelectorAll<HTMLElement>('tbody tr')[target];
    if (!element) return;
    element.tabIndex = -1;
    element.focus();
  }, [shown, busySeconds, status]);

  const go = (delta: number) => {
    if (changeCount === 0) return;
    const next = Math.max(0, Math.min(changeCount - 1, current + delta));
    setCurrent(next);
    const row = table.current?.querySelector<HTMLElement>(`tr[data-change="${next}"]`);
    if (!row) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    row.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
    row.classList.remove('diff-flash');
    void row.offsetWidth;
    row.classList.add('diff-flash');
  };
  const goNext = () => go(current < 0 ? 0 : 1);
  const goPrevious = () => go(-1);

  const keys = useRef({ goNext, goPrevious });
  keys.current = { goNext, goPrevious };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event)) return;
      if (event.key === 'n') {
        event.preventDefault();
        keys.current.goNext();
      } else if (event.key === 'p') {
        event.preventDefault();
        keys.current.goPrevious();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const hasText = panes.a.text !== '' || panes.b.text !== '';
  const described = result ? describe(result.model) : null;
  const canPatch = !!result && !result.model.identical;

  return (
    <div class="diff-wide">
      <PageShell title={meta.name} description={meta.description}>
        <div class="diff-inputs">
          {(['a', 'b'] as const).map((side) => {
            const pane = panes[side];
            const tags = pane.file && pane.name ? fileTags(pane.file) : [];
            const fileLabel = pane.name
              ? pane.name + (tags.length ? ` · ${tags.join(', ')}` : '')
              : undefined;
            return (
              <div
                key={side}
                class={dragging === side ? 'diff-pane diff-pane-drop' : 'diff-pane'}
                data-side={side}
                {...dragHandlers(side)}
              >
                <TextAreaField
                  label={sides[side].label}
                  id={`diff-text-${side}`}
                  value={pane.text}
                  onInput={(text) => {
                    updatePane(side, { ...pane, text });
                    scheduleTyping(text.length + panes[side === 'a' ? 'b' : 'a'].text.length);
                  }}
                  rows={12}
                  wrap="off"
                  mono
                  spellcheck={false}
                  autoComplete="off"
                  autoCapitalize="off"
                  placeholder={sides[side].placeholder}
                  inputRef={boxes[side]}
                  hint={fileLabel}
                />
                <div class="ui-actions">
                  <Button
                    onClick={() => {
                      openSide.current = side;
                      fileInput.current?.click();
                    }}
                  >
                    Open file
                  </Button>
                  <Button variant="text" onClick={() => clear(side)}>
                    Clear
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
        <input
          ref={fileInput}
          class="ui-visually-hidden"
          type="file"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) void readFile(openSide.current, file);
            event.currentTarget.value = '';
          }}
        />

        <section class="diff-options" aria-label="Options">
          <div class="diff-option-select">
            <SelectField
              label="Highlight"
              id="diff-inline"
              value={settings.inline}
              options={inlineOptions}
              onChange={(inline) => changeSettings({ inline }, true)}
            />
          </div>
          <div class="diff-option-select">
            <SelectField
              label="Context"
              id="diff-context"
              value={settings.context}
              options={contextOptions}
              onChange={(context: Context) => changeSettings({ context }, false)}
            />
          </div>
          <div class="diff-checks">
            <CheckboxField
              label="Ignore whitespace"
              hint="Spaces, tabs and indentation are not compared"
              id="diff-ignore-whitespace"
              checked={settings.ignWs}
              onChange={(ignWs) => changeSettings({ ignWs }, true)}
            />
            <CheckboxField
              label="Ignore case"
              id="diff-ignore-case"
              checked={settings.ignCase}
              onChange={(ignCase) => changeSettings({ ignCase }, true)}
            />
            <CheckboxField
              label="Ignore blank lines"
              hint="Added or removed empty lines do not count"
              id="diff-ignore-blank"
              checked={settings.ignBlank}
              onChange={(ignBlank) => changeSettings({ ignBlank }, true)}
            />
          </div>
          <Button onClick={swap} title="Swap the original and changed texts">
            Swap
          </Button>
        </section>

        <TabRow
          label="View"
          tabs={viewTabs}
          value={view}
          panelId={RESULT_PANEL}
          onChange={(value: View) => {
            setCurrent(-1);
            setExpanded(new Set());
            changeSettings({ view: value }, false);
          }}
        />
        <TabPanel id={RESULT_PANEL} value={view}>
          <div class="diff-bar">
            <p
              class="diff-summary"
              aria-live="polite"
              hidden={busySeconds !== null}
              ref={summaryLine}
              tabIndex={-1}
            >
              <SummaryLine status={status} summary={described?.summary ?? null} hasText={hasText} />
            </p>
            {busySeconds !== null && (
              <p class="diff-busy">
                Comparing… {busySeconds} s{' '}
                <Button variant="text" onClick={cancel}>
                  Cancel
                </Button>
              </p>
            )}
            <div class="ui-actions diff-actions">
              <Button
                onClick={goPrevious}
                disabled={changeCount === 0 || current <= 0}
                title="Previous change (p)"
                aria-keyshortcuts="p"
              >
                Previous
              </Button>
              <Button
                onClick={goNext}
                disabled={changeCount === 0 || current >= changeCount - 1}
                title="Next change (n)"
                aria-keyshortcuts="n"
              >
                Next
              </Button>
              <Button onClick={() => void copyPatch()} disabled={!canPatch}>
                Copy patch
              </Button>
              <Button onClick={() => void downloadPatch()} disabled={!canPatch}>
                Download patch
              </Button>
            </div>
          </div>
          <div class="diff-result" ref={table}>
            {shown === null ? (
              status.kind === 'idle' || status.kind === 'cancelled' ? (
                <p class="diff-placeholder">
                  {status.kind === 'cancelled'
                    ? 'Comparison cancelled.'
                    : 'Paste or open two texts to compare them.'}
                </p>
              ) : null
            ) : (
              shown.rows.length > 0 && <DiffTable {...shown} onExpand={expand} />
            )}
          </div>
          {described?.note && <p class="diff-note">{described.note}</p>}
        </TabPanel>

        <p class="diff-foot">
          <kbd>n</kbd> and <kbd>p</kbd> move to the next and previous change. The view and options
          are saved in this browser; the texts are not. Diffs are computed with{' '}
          <a href="https://github.com/kpdecker/jsdiff">jsdiff</a> (
          <a href={jsdiffLicense}>BSD-3-Clause</a>).
        </p>
      </PageShell>
      <Toast state={toast} />
    </div>
  );
}
