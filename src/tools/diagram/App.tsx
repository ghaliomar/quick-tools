import type { TargetedKeyboardEvent } from 'preact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { copyPng, copyText } from '../../shared/clipboard';
import { downloadBlob, downloadText } from '../../shared/download';
import { fitsCanvas } from '../../shared/export/svg-image';
import { clearHash } from '../../shared/hash';
import { loadState, saveState, storageKey } from '../../shared/storage';
import { readText } from '../../shared/files';
import {
  Button,
  FileDrop,
  PageShell,
  PreviewPanel,
  SelectField,
  TabPanel,
  TabRow,
  TextAreaField,
  Toast,
  ToolColumns,
  readToken,
  useToast,
} from '../../ui';
import { DiagramError, errorText } from './errors';
import { EXAMPLES } from './examples';
import {
  diagramSize,
  fitsPdf,
  pdfDownload,
  pdfSize,
  pngDownload,
  pngDpi,
  pngSize,
  svgDownload,
} from './export';
import { GraphvizRunner, REPLACED } from './graphviz';
import {
  baseName,
  ENGINES,
  EXTENSIONS,
  languageForFile,
  languageLabel,
  LANGUAGES,
  SKINS,
  THEMES,
  type Language,
} from './languages';
import meta from './meta';
import { sanitizeSvg } from './sanitize';
import { isShareHash, readShareHash, shareHash } from './share';
import {
  BACKGROUNDS,
  byteLength,
  DEFAULT_STATE,
  MAX_SOURCE_BYTES,
  parseSaved,
  RENDER_DELAY_MS,
  renderInput,
  sameInput,
  SCALES,
  STORAGE_TOOL,
  type DiagramState,
  type RenderInput,
} from './state';
import { parseWaveJson, renderWave } from './wavedrom';
import './diagram.css';
import dompurifyLicense from './LICENSE-dompurify.txt?url&no-inline';
import graphvizLicense from './LICENSE-graphviz.txt?url&no-inline';
import jspdfLicense from './LICENSE-jspdf.txt?url&no-inline';
import mermaidLicense from './LICENSE-mermaid.txt?url&no-inline';
import wavedromLicense from './LICENSE-wavedrom.txt?url&no-inline';

type MermaidModule = typeof import('./mermaid-render');

const KEY = storageKey(STORAGE_TOOL);
const PANEL_ID = 'diagram-language';
const ACCEPT = [...Object.keys(EXTENSIONS), 'application/json', 'text/vnd.graphviz'];
const EXAMPLE_OPTIONS = [
  { value: '', label: 'Choose an example' },
  ...EXAMPLES.map((example) => ({ value: example.id, label: example.label })),
];

interface Drawn {
  svg: SVGSVGElement;
  /** Show the preview with inverted colors (WaveDrom skins without a dark version). */
  invert: boolean;
}

interface Rendered extends Drawn {
  input: RenderInput;
  /** Blob URL of the preview image. */
  url: string;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Two spaces at the caret, kept in the text box's undo history where the browser allows. */
function insertSpaces(box: HTMLTextAreaElement) {
  // execCommand is deprecated but is the only way to keep the undo history.
  if (document.execCommand('insertText', false, '  ')) return;
  box.setRangeText('  ', box.selectionStart, box.selectionEnd, 'end');
  box.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Saved Mermaid sources larger than this are not drawn when the page opens. */
const LARGE_MERMAID_BYTES = 20 * 1024;

function heldBack(state: DiagramState): boolean {
  return state.language === 'mermaid' && byteLength(state.sources.mermaid) > LARGE_MERMAID_BYTES;
}

function useDarkMode(): boolean {
  const query = useMemo(() => window.matchMedia('(prefers-color-scheme: dark)'), []);
  const [dark, setDark] = useState(query.matches);
  useEffect(() => {
    const onChange = () => setDark(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [query]);
  return dark;
}

export function App() {
  const toast = useToast();
  // Stable across renders, unlike the toast object.
  const showToast = toast.show;
  const dark = useDarkMode();
  const [state, setState] = useState<DiagramState>(() => loadState(KEY, DEFAULT_STATE, parseSaved));
  const stateRef = useRef(state);
  // With a share link in the address, nothing is drawn until the link is read.
  // A large saved Mermaid source waits for Ctrl+Enter or an edit: Mermaid runs
  // on the page with no time limit, and a source that stalls the page would
  // otherwise stall it again on every visit.
  const [requested, setRequested] = useState<RenderInput | null>(() =>
    isShareHash(location.hash) || heldBack(state) ? null : renderInput(state, dark),
  );
  const [rendered, setRendered] = useState<Rendered | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const leaveOnTab = useRef(false);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  // One Graphviz worker for the preview and one for downloads in dark mode,
  // so a download never stops a layout the preview is waiting for.
  const previewRunner = useMemo(() => new GraphvizRunner(), []);
  const exportRunner = useRef<GraphvizRunner | null>(null);
  const mermaidRef = useRef<Promise<MermaidModule> | null>(null);
  const sequence = useRef(0);
  const darkRef = useRef(dark);
  darkRef.current = dark;

  const loadMermaid = useCallback((): Promise<MermaidModule> => {
    if (!mermaidRef.current) {
      const loading = import('./mermaid-render');
      mermaidRef.current = loading;
      loading.catch(() => {
        // A failed load can be tried again with the next render.
        if (mermaidRef.current === loading) mermaidRef.current = null;
      });
    }
    return mermaidRef.current;
  }, []);

  /** Draws a source and cleans the SVG. Throws DiagramError for problems in the source. */
  const draw = useCallback(
    async (
      input: RenderInput,
      runner: GraphvizRunner,
      onBusy?: (text: string | null) => void,
    ): Promise<Drawn> => {
      if (byteLength(input.source) > MAX_SOURCE_BYTES) {
        throw new DiagramError(`The source is larger than ${MAX_SOURCE_BYTES / 1024} KB.`);
      }
      if (input.language === 'wavedrom') {
        const result = renderWave(parseWaveJson(input.source), {
          skin: input.setting,
          dark: input.dark,
        });
        return { svg: sanitizeSvg(result.svg), invert: result.invert };
      }
      if (input.language === 'dot') {
        const svg = await runner.render({
          source: input.source,
          engine: input.setting,
          ...(input.dark && { colors: { ink: readToken('fg') } }),
        });
        return { svg: sanitizeSvg(svg), invert: false };
      }
      let module: MermaidModule;
      if (mermaidRef.current) {
        module = await mermaidRef.current;
      } else {
        onBusy?.('Loading Mermaid…');
        try {
          module = await loadMermaid();
        } catch (failure) {
          throw new Error(`Mermaid could not be loaded (${message(failure)}).`, { cause: failure });
        } finally {
          onBusy?.(null);
        }
      }
      const svg = await module.renderMermaid(input.source, input.dark ? 'dark' : input.setting);
      return { svg: sanitizeSvg(svg), invert: false };
    },
    [loadMermaid],
  );

  const renderNow = useCallback(() => {
    clearTimeout(timer.current);
    setRequested(renderInput(stateRef.current, darkRef.current));
  }, []);

  const update = useCallback(
    (next: DiagramState, now: boolean) => {
      stateRef.current = next;
      setState(next);
      clearTimeout(timer.current);
      if (now) renderNow();
      else timer.current = setTimeout(renderNow, RENDER_DELAY_MS);
    },
    [renderNow],
  );

  // A share link replaces the saved source of its language.
  const applyLink = useCallback(
    (hash: string) => {
      if (!isShareHash(hash)) return;
      clearHash();
      readShareHash(hash, MAX_SOURCE_BYTES).then(
        (shared) => {
          if (!shared) return;
          const current = stateRef.current;
          update(
            {
              ...current,
              language: shared.language,
              sources: { ...current.sources, [shared.language]: shared.source },
            },
            true,
          );
          setFileName(null);
        },
        (failure: unknown) => showToast(message(failure)),
      );
    },
    [update, showToast],
  );

  useEffect(() => {
    applyLink(location.hash);
    const onHash = () => applyLink(location.hash);
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener('hashchange', onHash);
      clearTimeout(timer.current);
      previewRunner.dispose();
      exportRunner.current?.dispose();
    };
  }, [applyLink, previewRunner]);

  useEffect(() => {
    saveState(KEY, state);
  }, [state]);

  // Dark mode changes the preview at once.
  useEffect(() => {
    if (requested && requested.dark !== dark) renderNow();
  }, [dark, requested, renderNow]);

  useEffect(() => {
    const input = requested;
    if (!input) return;
    if (!input.source.trim()) {
      sequence.current += 1;
      setRendered(null);
      setError(null);
      setBusy(null);
      return;
    }
    if (sameInput(input, rendered?.input ?? null)) {
      setError(null);
      return;
    }
    const id = ++sequence.current;
    const current = () => id === sequence.current;
    draw(input, previewRunner, (text) => current() && setBusy(text)).then(
      (drawn) => {
        if (!current()) return;
        const file = svgDownload(drawn.svg);
        const url = URL.createObjectURL(new Blob([file], { type: 'image/svg+xml' }));
        setRendered((old) => {
          if (old) URL.revokeObjectURL(old.url);
          return { ...drawn, input, url };
        });
        setError(null);
      },
      (failure: unknown) => {
        if (!current() || failure === REPLACED) return;
        setError(errorText(failure));
      },
    );
    // `rendered` is read only to skip work already done, so it is not a dependency.
  }, [requested, draw, previewRunner]);

  const onKeyDown = (event: TargetedKeyboardEvent<HTMLTextAreaElement>) => {
    const plain = !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey;
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      renderNow();
    } else if (event.key === 'Escape') {
      leaveOnTab.current = true;
      return;
    } else if (event.key === 'Tab' && plain && !leaveOnTab.current) {
      event.preventDefault();
      insertSpaces(event.currentTarget);
    }
    leaveOnTab.current = false;
  };

  /**
   * The drawing for a download: the light version of the source as it is now,
   * drawn again when the preview is dark or behind.
   */
  const downloadSvgElement = async (): Promise<SVGSVGElement | null> => {
    const input = renderInput(stateRef.current, false);
    if (!input.source.trim()) {
      toast.show('Nothing to save yet');
      return null;
    }
    if (rendered && !error && sameInput(rendered.input, input)) return rendered.svg;
    const runner = dark ? (exportRunner.current ??= new GraphvizRunner()) : previewRunner;
    try {
      return (await draw(input, runner)).svg;
    } catch (failure) {
      if (failure === REPLACED) return null;
      toast.show(`The diagram has an error: ${errorText(failure)}`);
      return null;
    }
  };

  const name = fileName ?? 'diagram';

  const downloadSvg = async () => {
    const svg = await downloadSvgElement();
    if (svg) downloadText(svgDownload(svg), `${name}.svg`, 'image/svg+xml');
  };

  const scale = Number(state.scale);
  const white = state.background === 'white';

  const pngFor = async (svg: SVGSVGElement): Promise<Blob> => {
    const size = diagramSize(svg);
    const pixels = size && pngSize(size, scale);
    if (pixels && !fitsCanvas(pixels)) {
      throw new Error(
        `Too large for a PNG (${pixels.width} × ${pixels.height} px). Try a smaller scale, or the SVG.`,
      );
    }
    return pngDownload(svg, scale, white);
  };

  const downloadPng = async () => {
    const svg = await downloadSvgElement();
    if (!svg) return;
    try {
      downloadBlob(await pngFor(svg), `${name}.png`);
    } catch (failure) {
      toast.show(`PNG download failed: ${message(failure)}`);
    }
  };

  const downloadPdf = async () => {
    const svg = await downloadSvgElement();
    if (!svg) return;
    try {
      downloadBlob(await pdfDownload(svg, white), `${name}.pdf`);
    } catch (failure) {
      toast.show(`PDF download failed: ${message(failure)}`);
    }
  };

  const copySvg = async () => {
    const svg = await downloadSvgElement();
    if (!svg) return;
    toast.show((await copyText(svgDownload(svg))) ? 'SVG copied' : 'Clipboard unavailable');
  };

  const copyImage = async () => {
    // The clipboard write starts inside the click, as Safari requires; the
    // image follows.
    const png = downloadSvgElement().then((svg) => {
      if (!svg) throw new Error('nothing');
      return pngFor(svg);
    });
    png.catch(() => undefined);
    const result = await copyPng(png);
    if (result === 'copied') toast.show('PNG copied');
    else if (result === 'unsupported') toast.show('This browser cannot copy images');
    else {
      try {
        await png;
        toast.show('Clipboard unavailable');
      } catch (failure) {
        if (message(failure) !== 'nothing') toast.show(message(failure));
      }
    }
  };

  const share = async () => {
    const { language, sources } = stateRef.current;
    const source = sources[language];
    if (!source.trim()) {
      toast.show('Nothing to share');
      return;
    }
    if (byteLength(source) > MAX_SOURCE_BYTES) {
      toast.show(`The source is larger than ${MAX_SOURCE_BYTES / 1024} KB`);
      return;
    }
    const link = location.origin + location.pathname + (await shareHash(language, source));
    toast.show((await copyText(link)) ? 'Share link copied' : 'Clipboard unavailable');
  };

  const openFiles = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const language = languageForFile(file.name);
    if (!language) {
      toast.show(`${file.name} is not a .json, .json5, .dot, .gv, .mmd or .mermaid file`);
      return;
    }
    if (file.size > MAX_SOURCE_BYTES * 4) {
      toast.show(`${file.name} is larger than ${MAX_SOURCE_BYTES / 1024} KB`);
      return;
    }
    let text: string;
    try {
      text = await readText(file);
    } catch (failure) {
      toast.show(`${file.name} could not be read (${message(failure)})`);
      return;
    }
    if (byteLength(text) > MAX_SOURCE_BYTES) {
      toast.show(`${file.name} is larger than ${MAX_SOURCE_BYTES / 1024} KB`);
      return;
    }
    const current = stateRef.current;
    update({ ...current, language, sources: { ...current.sources, [language]: text } }, true);
    setFileName(baseName(file.name));
  };

  const chooseExample = (id: string) => {
    const example = EXAMPLES.find((entry) => entry.id === id);
    if (!example) return;
    const current = stateRef.current;
    update(
      {
        ...current,
        language: example.language,
        sources: { ...current.sources, [example.language]: example.source },
      },
      true,
    );
    setFileName(null);
  };

  const language = state.language;
  const source = state.sources[language];
  const current = renderInput(state, dark);
  const stale = !!rendered && (!sameInput(rendered.input, current) || error !== null);
  const size = rendered ? diagramSize(rendered.svg) : null;
  const zoomFit = state.zoom === 'fit';

  let caption = '\u00a0';
  if (rendered && size && !error) {
    const px = pngSize(size, scale);
    const pt = pdfSize(size);
    caption = `${Math.round(size.width)} × ${Math.round(size.height)} px · PNG ${px.width} × ${px.height} px at ${pngDpi(scale)} dpi`;
    if (fitsPdf(pt)) caption += ` · PDF ${Math.round(pt.width)} × ${Math.round(pt.height)} pt`;
  }

  let placeholder: string | null = null;
  if (!rendered && !error && !busy) {
    if (!requested && heldBack(state)) {
      placeholder =
        'Large Mermaid sources are not drawn when the page opens. Press Ctrl+Enter (⌘+Enter on a Mac) in the editor to draw this one.';
    } else placeholder = source.trim() ? 'Drawing…' : 'The diagram will show up here.';
  }

  const setting =
    language === 'wavedrom' ? (
      <SelectField
        label="Skin"
        value={state.skin}
        options={SKINS}
        hint="For timing diagrams. A skin set in the source's config wins."
        onChange={(skin) => update({ ...state, skin }, true)}
      />
    ) : language === 'dot' ? (
      <SelectField
        label="Layout engine"
        value={state.engine}
        options={ENGINES}
        onChange={(engine) => update({ ...state, engine }, true)}
      />
    ) : (
      <SelectField
        label="Theme"
        value={state.theme}
        options={THEMES}
        hint="Used for downloads, and for the preview in light mode."
        onChange={(theme) => update({ ...state, theme }, true)}
      />
    );

  const settings = (
    <>
      <TabRow<Language>
        label="Language"
        tabs={LANGUAGES}
        value={language}
        panelId={PANEL_ID}
        onChange={(next) => {
          update({ ...state, language: next }, true);
          setFileName(null);
        }}
      />
      <TabPanel id={PANEL_ID} value={language}>
        <TextAreaField
          label={`${languageLabel(language)} source`}
          mono
          rows={14}
          wrap="off"
          value={source}
          onInput={(value) =>
            update({ ...state, sources: { ...state.sources, [language]: value } }, false)
          }
          onKeyDown={onKeyDown}
          inputRef={boxRef}
          spellcheck={false}
          autoComplete="off"
          hint="Draws after a short pause, or right away with Ctrl+Enter (⌘+Enter on a Mac). Tab inserts two spaces; press Esc and then Tab to move on."
        />
        {setting}
      </TabPanel>
      <SelectField label="Examples" value="" options={EXAMPLE_OPTIONS} onChange={chooseExample} />
      <FileDrop
        accept={ACCEPT}
        onFiles={(files) => void openFiles(files)}
        onReject={(files) =>
          toast.show(
            `${files[0]?.name ?? 'That file'} is not a .json, .json5, .dot, .gv, .mmd or .mermaid file`,
          )
        }
      >
        or drop a .json, .json5, .dot, .gv, .mmd or .mermaid file here
      </FileDrop>
      <SelectField
        label="PNG scale"
        value={state.scale}
        options={SCALES}
        onChange={(next) => update({ ...state, scale: next }, false)}
      />
      <SelectField
        label="Background"
        value={state.background}
        options={BACKGROUNDS}
        hint="For PNG and PDF files. SVG files are always transparent."
        onChange={(background) => update({ ...state, background }, false)}
      />
    </>
  );

  const outputClass = [
    'diagram-output',
    zoomFit ? 'diagram-fit' : 'diagram-actual',
    stale ? 'diagram-stale' : '',
    rendered?.invert ? 'diagram-invert' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <PageShell
      title={meta.name}
      description="Type WaveDrom, Graphviz or Mermaid source and see the diagram."
    >
      <ToolColumns settings={settings}>
        <PreviewPanel caption={caption} label="Preview">
          <div class={outputClass} tabIndex={rendered && !zoomFit ? 0 : undefined}>
            {rendered && size && (
              <img
                src={rendered.url}
                alt={`${languageLabel(rendered.input.language)} diagram`}
                width={Math.round(size.width)}
                height={Math.round(size.height)}
              />
            )}
            {placeholder && <span class="ui-muted diagram-placeholder">{placeholder}</span>}
          </div>
        </PreviewPanel>
        <div class="diagram-zoom" role="group" aria-label="Zoom">
          <Button
            variant="text"
            aria-pressed={zoomFit}
            onClick={() => update({ ...state, zoom: 'fit' }, false)}
          >
            Fit
          </Button>
          <Button
            variant="text"
            aria-pressed={!zoomFit}
            onClick={() => update({ ...state, zoom: '100' }, false)}
          >
            100%
          </Button>
          <span class="ui-muted diagram-busy" aria-live="polite">
            {busy}
          </span>
        </div>
        <p class="ui-error diagram-error" aria-live="polite">
          {error}
        </p>
        <div class="ui-actions">
          <Button variant="primary" onClick={() => void downloadSvg()}>
            Download SVG
          </Button>
          <Button onClick={() => void downloadPng()}>Download PNG</Button>
          <Button onClick={() => void downloadPdf()}>Download PDF</Button>
          <Button onClick={() => void copySvg()}>Copy SVG</Button>
          <Button onClick={() => void copyImage()}>Copy PNG</Button>
          <Button onClick={() => void share()}>Share link</Button>
        </div>
      </ToolColumns>
      <p class="ui-muted diagram-credit">
        Drawing uses WaveDrom (<a href={wavedromLicense}>MIT</a>), Graphviz through viz.js (
        <a href={graphvizLicense}>EPL-2.0 and MIT</a>) and Mermaid (
        <a href={mermaidLicense}>MIT, with its dependencies' licenses</a>). DOMPurify (
        <a href={dompurifyLicense}>MPL-2.0 or Apache-2.0</a>) cleans the SVG, and jsPDF with
        svg2pdf.js (<a href={jspdfLicense}>MIT</a>) writes the PDF.
      </p>
      <Toast state={toast} />
    </PageShell>
  );
}
