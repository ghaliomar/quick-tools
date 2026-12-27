import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { copyText } from '../../shared/clipboard';
import { downloadBytes, downloadText } from '../../shared/download';
import { looksLikePdf, readBytes } from '../../shared/files';
import { lazy, needsReload, RELOAD_MESSAGE } from '../../shared/lazy';
import { saveState } from '../../shared/storage';
import {
  Button,
  CheckboxField,
  FileDrop,
  PageShell,
  PreviewPanel,
  SelectField,
  TabPanel,
  TabRow,
  TextField,
  Toast,
  ToolColumns,
  useToast,
} from '../../ui';
import { languages, megabytes, type LangCode } from './langs';
import meta from './meta';
import { MAX_FILE_BYTES, MIN_EXISTING_TEXT, pickPages } from './pages';
import type { PageResult, Runner, Source } from './run';
import { layouts, STORAGE_KEY, type Layout, type OcrSettings } from './settings';
import { assembleText, outputNames, pageMarker } from './text';
import pdfLibLicense from '../pdf/LICENSE-pdf-lib.txt?url';
import pdfjsLicense from '../pdf/LICENSE-pdfjs.txt?url';
import tessdataLicense from './LICENSE-tessdata.txt?url';
import tesseractLicense from './LICENSE-tesseract.txt?url';
import './ocr.css';

// OCR: images and PDF pages are recognized with Tesseract in web workers. The text can be
// copied or downloaded, and the pages saved as a searchable PDF.

/** Words below this confidence are marked on the page preview. */
const LOW_CONFIDENCE = 60;

/** pdf.js, loaded with the first PDF. */
const loadPdfjs = lazy(() => import('../../shared/pdfjs'));
/** Tesseract and the page drawing code, loaded with the first file. */
const loadRunner = lazy(() => import('./run'));
/** The searchable PDF writer, loaded on the first save. */
const loadWriter = lazy(() => import('./writer'));

type Tab = 'text' | 'pages';
const tabs: readonly { value: Tab; label: string }[] = [
  { value: 'text', label: 'Text' },
  { value: 'pages', label: 'Pages' },
];

const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

const percent = (n: number) => `${Math.round(n)}%`;

function summary(source: Source): string {
  if (source.kind === 'pdf')
    return `${source.name}, ${source.pageCount} ${source.pageCount === 1 ? 'page' : 'pages'}`;
  if (source.files.length === 1) return source.files[0]?.name ?? '';
  return `${source.files.length} images: ${source.files.map((f) => f.name).join(', ')}`;
}

/**
 * The text box: each line is its own block with dir="auto", so it takes its direction from
 * its first letters. Blocks of lines (not paragraphs with margins) keep a selection copied by
 * hand free of extra blank lines.
 */
function TextView({ pages, markers }: { pages: readonly PageResult[]; markers: boolean }) {
  return (
    <div class="ocr-text" role="region" aria-label="Recognized text" tabIndex={0}>
      {pages.map((page) => (
        <div class="ocr-text-page" key={page.label + page.index}>
          {markers && (
            <div class="ocr-marker" dir="ltr">
              {pageMarker(page.label)}
              <span class="ocr-marker-note">
                {page.confidence === null ? ' not recognized' : ` ${percent(page.confidence)}`}
              </span>
            </div>
          )}
          {page.text.split('\n').map((line, i) =>
            line ? (
              <div
                class="ocr-line"
                dir="auto"
                lang={
                  /[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]/.test(line)
                    ? 'ar'
                    : undefined
                }
                key={i}
              >
                {line}
              </div>
            ) : (
              <div class="ocr-blank" key={i}>
                <br />
              </div>
            ),
          )}
        </div>
      ))}
    </div>
  );
}

/** A page image with a box drawn around each word. */
function PageView({ page }: { page: PageResult }) {
  const preview = page.preview;
  if (!preview) return <p class="ocr-page-note">{page.note}</p>;
  const low = page.words.filter((w) => w.confidence < LOW_CONFIDENCE).length;
  return (
    <div class="ocr-page-wrap">
      <div class="ocr-page" style={{ aspectRatio: `${preview.width} / ${preview.height}` }}>
        <img src={preview.url} alt={`${page.label}, as read`} />
        <svg
          viewBox={`0 0 ${preview.width} ${preview.height}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {page.words.map((w, i) => (
            <rect
              key={i}
              class={w.confidence < LOW_CONFIDENCE ? 'ocr-box ocr-box-low' : 'ocr-box'}
              x={w.box.x0}
              y={w.box.y0}
              width={Math.max(1, w.box.x1 - w.box.x0)}
              height={Math.max(1, w.box.y1 - w.box.y0)}
            />
          ))}
        </svg>
      </div>
      <p class="ui-hint ocr-legend">
        {page.words.length} {page.words.length === 1 ? 'word' : 'words'}
        {low ? `, ${low} under ${LOW_CONFIDENCE}% confidence (dashed outline)` : ''}.
      </p>
    </div>
  );
}

export function OcrPage({ initial }: { initial: OcrSettings }) {
  const toast = useToast();
  const [settings, setSettings] = useState(initial);
  const [source, setSource] = useState<Source | null>(null);
  const [range, setRange] = useState('');
  const [results, setResults] = useState<readonly (PageResult | undefined)[]>([]);
  const [total, setTotal] = useState(0);
  const [stopped, setStopped] = useState(false);
  const [busy, setBusy] = useState<{ status: string; progress: number } | null>(null);
  const [opening, setOpening] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [tab, setTab] = useState<Tab>('text');
  const [cursor, setCursor] = useState(0);
  const runner = useRef<Runner | null>(null);
  const abort = useRef<AbortController | null>(null);
  const sourceRef = useRef<Source | null>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    saveState(STORAGE_KEY, settings);
  }, [settings]);

  const set = <K extends keyof OcrSettings>(key: K, value: OcrSettings[K]) =>
    setSettings((s) => ({ ...s, [key]: value }));

  const done = useMemo(() => results.filter((r): r is PageResult => !!r), [results]);
  const text = assembleText(done, total > 1);
  const names = source
    ? outputNames(source.kind === 'pdf' ? [source.name] : source.files.map((f) => f.name))
    : null;
  const picked = source?.kind === 'pdf' ? pickPages(range, source.pageCount) : null;
  const langError = settings.langs.length ? undefined : 'Choose at least one language.';

  /** Forgets the last run's results and their preview images. */
  const clearResults = () => {
    setResults((list) => {
      for (const r of list) if (r?.preview) URL.revokeObjectURL(r.preview.url);
      return [];
    });
    setTotal(0);
    setStopped(false);
    setCursor(0);
  };

  const startRunner = async () => {
    const { Runner } = await loadRunner();
    return (runner.current ??= new Runner());
  };

  // ----- opening files -----

  const openPdf = async (file: File): Promise<Source | null> => {
    const bytes = await readBytes(file);
    if (!looksLikePdf(bytes)) {
      setMessage(`${file.name}: this file is not a PDF.`);
      return null;
    }
    const { openPdf: open, needsPassword } = await loadPdfjs();
    let doc;
    try {
      doc = await open(bytes).promise;
    } catch (e) {
      if (needsReload(e)) throw e;
      setMessage(
        `${file.name}: ` +
          ((await needsPassword(bytes))
            ? 'this PDF needs a password to open, and password-protected files cannot be opened here.'
            : `this PDF looks damaged and could not be read (${e instanceof Error ? e.message : String(e)}).`),
      );
      return null;
    }
    const { info } = await doc.getMetadata();
    if ((info as Record<string, unknown> | undefined)?.EncryptFilterName) {
      void doc.loadingTask.destroy();
      setMessage(
        `${file.name}: this PDF is encrypted to restrict editing or copying, so its pages cannot be copied into a new file here.`,
      );
      return null;
    }
    return { kind: 'pdf', name: file.name, bytes, doc, pageCount: doc.numPages };
  };

  const openFiles = async (files: File[], rejected: File[] = []) => {
    if (busyRef.current) return;
    setMessage('');
    if (!files.length) {
      if (rejected[0]) setMessage(`${rejected[0].name}: not an image or a PDF this page opens.`);
      return;
    }
    const large = files.find((f) => f.size > MAX_FILE_BYTES);
    if (large) {
      setMessage(`${large.name}: larger than 50 MB, which is the most this page opens.`);
      return;
    }
    const pdfs = files.filter(isPdf);
    if (pdfs.length > 1 || (pdfs.length && pdfs.length < files.length)) {
      setMessage('Open one PDF, or one or more images.');
      return;
    }
    setOpening(true);
    try {
      const next: Source | null = pdfs[0] ? await openPdf(pdfs[0]) : { kind: 'images', files };
      if (!next) return;
      const old = sourceRef.current;
      if (old?.kind === 'pdf') void old.doc.loadingTask.destroy();
      sourceRef.current = next;
      setSource(next);
      setRange('');
      clearResults();
      if (rejected[0]) setMessage(`${rejected[0].name}: not an image or a PDF this page opens.`);
      // Tesseract and the language data load while the settings are chosen.
      (await startRunner()).prewarm(settings.langs);
    } catch (e) {
      setMessage(needsReload(e) ? RELOAD_MESSAGE : `Could not open the file (${String(e)}).`);
    } finally {
      setOpening(false);
    }
  };

  // Ctrl+V or Cmd+V with an image on the clipboard opens it. Pasting text into a field is left
  // alone.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const files = [...(event.clipboardData?.files ?? [])].filter((f) =>
        f.type.startsWith('image/'),
      );
      if (!files.length) return;
      event.preventDefault();
      void openFiles(files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  // ----- recognition -----

  const recognize = async () => {
    const src = sourceRef.current;
    if (!src || busyRef.current || langError) return;
    const positions =
      src.kind === 'pdf' ? pickPages(range, src.pageCount).pages : src.files.map((_, i) => i);
    if (!positions?.length) return;
    clearResults();
    setMessage('');
    setTotal(positions.length);
    setResults(new Array<PageResult | undefined>(positions.length).fill(undefined));
    setBusy({ status: 'Loading the OCR engine…', progress: 0 });
    busyRef.current = true;
    const ctrl = new AbortController();
    abort.current = ctrl;
    try {
      const r = await startRunner();
      await r.run(
        src,
        positions,
        settings,
        {
          status: (status) => setBusy((b) => (b ? { ...b, status } : b)),
          progress: (progress) => setBusy((b) => (b ? { ...b, progress } : b)),
          page: (result, position) =>
            setResults((list) => {
              const next = [...list];
              next[position] = result;
              return next;
            }),
        },
        ctrl.signal,
      );
    } catch (e) {
      if (ctrl.signal.aborted) setStopped(true);
      else {
        runner.current?.stop();
        setStopped(true);
        setMessage(
          needsReload(e)
            ? RELOAD_MESSAGE
            : `Recognition stopped: ${e instanceof Error ? e.message : String(e)}. Reloading the page may help.`,
        );
      }
    } finally {
      abort.current = null;
      busyRef.current = false;
      setBusy(null);
    }
  };

  const cancel = () => {
    abort.current?.abort();
    runner.current?.stop();
  };

  // ----- output -----

  const copy = async () => {
    toast.show(
      (await copyText(text)) ? 'Copied the text.' : 'Could not copy; select the text instead.',
    );
  };

  const saveText = () => {
    if (names) downloadText(text, names.txt);
  };

  const savePdf = async () => {
    const src = sourceRef.current;
    if (!src || !names) return;
    setSaving(true);
    setMessage('');
    try {
      const writer = await loadWriter();
      const bytes =
        src.kind === 'images'
          ? await writer.mergePdfs(done.flatMap((r) => (r.pdf ? [r.pdf] : [])))
          : await writer.addTextLayers(
              src.bytes,
              done.flatMap((r) => (r.pdf ? [{ index: r.index, pdf: r.pdf, turn: r.turn }] : [])),
            );
      downloadBytes(bytes, names.pdf, 'application/pdf');
    } catch (e) {
      setMessage(
        needsReload(e)
          ? RELOAD_MESSAGE
          : `The searchable PDF could not be written (${e instanceof Error ? e.message : String(e)}).`,
      );
    } finally {
      setSaving(false);
    }
  };

  const running = busy !== null;
  const recognized = done.filter((r) => r.pdf).length;
  const doneLine = running
    ? ''
    : stopped
      ? `Stopped after ${done.length} of ${total} ${total === 1 ? 'page' : 'pages'}.`
      : total
        ? `Recognized ${total === 1 ? 'the page' : `${total} pages`}.`
        : '';
  const page = done[Math.min(cursor, done.length - 1)];

  const settingsColumn = (
    <>
      <FileDrop
        multiple
        accept={meta.fileTypes}
        buttonLabel="Open files"
        disabled={running || opening}
        onFiles={(files) => void openFiles(files)}
        onReject={(files) => void openFiles([], files)}
      >
        or drop images or a PDF here. Ctrl+V (⌘V on a Mac) pastes an image.
      </FileDrop>
      <p class="ocr-source" aria-live="polite">
        {opening ? 'Opening…' : source ? summary(source) : ''}
      </p>
      <p class="ocr-message" role="alert">
        {message}
      </p>
      <fieldset class="ocr-langs" aria-describedby="ocr-langs-hint ocr-langs-error">
        <legend class="ui-label">Languages</legend>
        {languages.map((lang) => (
          <CheckboxField
            key={lang.code}
            id={`ocr-lang-${lang.code}`}
            label={lang.name}
            checked={settings.langs.includes(lang.code)}
            disabled={running}
            onChange={(on) =>
              set(
                'langs',
                on
                  ? [...settings.langs, lang.code]
                  : settings.langs.filter((c: LangCode) => c !== lang.code),
              )
            }
          />
        ))}
        <p class="ui-hint" id="ocr-langs-hint">
          Choose every language on the page. Each loads from this site the first time it is used (
          {languages.map((l) => `${l.name} ${megabytes(l.bytes)}`).join(', ')}), and the browser
          keeps it.
        </p>
        <p class="ui-error" id="ocr-langs-error" aria-live="polite">
          {langError}
        </p>
      </fieldset>
      <SelectField
        id="ocr-layout"
        label="Layout"
        value={settings.layout}
        options={layouts}
        disabled={running}
        onChange={(layout: Layout) => set('layout', layout)}
      />
      <CheckboxField
        id="ocr-rotate"
        label="Auto-rotate"
        checked={settings.autoRotate}
        disabled={running}
        onChange={(on) => set('autoRotate', on)}
        hint="Pages that read poorly are also tried turned sideways and upside down."
      />
      {source?.kind === 'pdf' && (
        <>
          <TextField
            id="ocr-range"
            label="Pages"
            value={range}
            placeholder={`All ${source.pageCount}`}
            spellcheck={false}
            autoComplete="off"
            disabled={running}
            onInput={setRange}
            hint="Such as 1-3, 5. Empty for every page."
            error={picked?.error}
          />
          <CheckboxField
            id="ocr-skip"
            label="Skip pages that already have text"
            checked={settings.skipText}
            disabled={running}
            onChange={(on) => set('skipText', on)}
            hint={`Pages with at least ${MIN_EXISTING_TEXT} characters of text are taken from the PDF instead.`}
          />
        </>
      )}
      <Button
        id="ocr-run"
        variant="primary"
        disabled={!source || running || opening || !!langError || !!picked?.error}
        onClick={() => void recognize()}
      >
        Recognize
      </Button>
    </>
  );

  return (
    <PageShell title={meta.name} description={meta.description}>
      <ToolColumns settings={settingsColumn}>
        <div class="ocr-busy">
          <p class="ocr-status" aria-live="polite">
            {busy?.status ?? doneLine}
          </p>
          {running && (
            <>
              <progress
                class="ocr-progress"
                max={1}
                value={busy.progress}
                aria-label="Recognition progress"
              />
              <Button id="ocr-cancel" onClick={cancel}>
                Cancel
              </Button>
            </>
          )}
        </div>
        <TabRow label="Output" panelId="ocr-output" tabs={tabs} value={tab} onChange={setTab} />
        <TabPanel id="ocr-output" value={tab}>
          {tab === 'text' ? (
            <>
              {done.length ? (
                <TextView pages={done} markers={total > 1} />
              ) : (
                <p class="ocr-empty">
                  {running
                    ? 'The text shows here as pages are done.'
                    : 'Open a file and press Recognize.'}
                </p>
              )}
              {total === 1 && done[0]?.confidence != null && (
                <p class="ui-hint">Mean confidence {percent(done[0].confidence)}.</p>
              )}
              {done.some((r) => r.note) && (
                <ul class="ocr-notes">
                  {done
                    .filter((r) => r.note)
                    .map((r) => (
                      <li key={r.label + r.index}>
                        {r.label}: {r.note}
                      </li>
                    ))}
                </ul>
              )}
              <div class="ocr-actions">
                <Button id="ocr-copy" disabled={!text} onClick={() => void copy()}>
                  Copy
                </Button>
                <Button id="ocr-download" disabled={!text} onClick={saveText}>
                  Download .txt
                </Button>
                <Button
                  id="ocr-save-pdf"
                  disabled={running || saving || !recognized}
                  onClick={() => void savePdf()}
                >
                  {saving ? 'Saving…' : 'Save searchable PDF'}
                </Button>
              </div>
            </>
          ) : (
            <>
              <PreviewPanel
                label="Page preview"
                caption={
                  page
                    ? `${page.label}${page.confidence === null ? '' : `, ${percent(page.confidence)} mean confidence`}${page.turn ? `, turned ${page.turn}°` : ''}`
                    : undefined
                }
              >
                {page ? (
                  <PageView page={page} />
                ) : (
                  <p class="ocr-empty">Each page shows here with a box around every word.</p>
                )}
              </PreviewPanel>
              <div class="ocr-actions">
                <Button
                  id="ocr-prev"
                  disabled={!page || cursor <= 0}
                  onClick={() => setCursor((c) => Math.max(0, c - 1))}
                >
                  Previous page
                </Button>
                <Button
                  id="ocr-next"
                  disabled={!page || cursor >= done.length - 1}
                  onClick={() => setCursor((c) => Math.min(done.length - 1, c + 1))}
                >
                  Next page
                </Button>
              </div>
            </>
          )}
        </TabPanel>
      </ToolColumns>
      <p class="ocr-foot ui-hint">
        Files stay in this browser. Text recognition by Tesseract through tesseract.js (
        <a href={tesseractLicense}>Apache License 2.0, with the notices of the libraries it uses</a>
        ), language data from tessdata (<a href={tessdataLicense}>Apache License 2.0</a>), PDF pages
        drawn by pdf.js (<a href={pdfjsLicense}>Apache License 2.0</a>), searchable PDFs written
        with @cantoo/pdf-lib (
        <a href={pdfLibLicense}>MIT, with the notices of the libraries it uses</a>).
      </p>
      <Toast state={toast} />
    </PageShell>
  );
}
