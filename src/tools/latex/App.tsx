import type { TargetedKeyboardEvent } from 'preact';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { copyText } from '../../shared/clipboard';
import { downloadBlob, downloadText } from '../../shared/download';
import { clearHash } from '../../shared/hash';
import { loadState, saveState, storageKey } from '../../shared/storage';
import {
  Button,
  CheckboxField,
  PageShell,
  PreviewPanel,
  SelectField,
  TextAreaField,
  Toast,
  ToolColumns,
  useToast,
} from '../../ui';
import {
  fitsCanvas,
  PNG_DPI,
  pngDownload,
  pngDownloadSize,
  pointSize,
  svgDownload,
  viewBoxSize,
} from './export';
import meta from './meta';
import {
  DEFAULT_STATE,
  initialState,
  mathInput,
  parseSaved,
  RENDER_DELAY_MS,
  shareLink,
  SIZES,
  sizeScale,
  STORAGE_TOOL,
  texFromHash,
  type LatexState,
  type MathInput,
} from './state';
import './latex.css';
// MathJax and mhchemParser are Apache-2.0. LICENSE-mathjax.txt is a copy of
// MathJax's LICENSE file, served with the page.
import apacheLicense from './LICENSE-mathjax.txt?url';

type Renderer = typeof import('./mathjax');

const KEY = storageKey(STORAGE_TOOL);
const ERROR_ID = 'latex-error';

/** Starts loading MathJax as soon as this module runs, so it is ready sooner. */
const rendererPromise: Promise<Renderer> = import('./mathjax');

interface Rendered {
  input: MathInput;
  svg: SVGSVGElement;
}

function sameInput(a: MathInput | null, b: MathInput | null): boolean {
  return a?.tex === b?.tex && a?.display === b?.display;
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

function startState(): { state: LatexState; fromLink: boolean } {
  const saved = loadState(KEY, DEFAULT_STATE, parseSaved);
  const state = initialState(saved, location.hash);
  return { state, fromLink: state !== saved };
}

export function App() {
  const toast = useToast();
  const [start] = useState(startState);
  const [state, setState] = useState(start.state);
  const stateRef = useRef(state);
  const [requested, setRequested] = useState(() => mathInput(start.state));
  const [renderer, setRenderer] = useState<Renderer | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rendered, setRendered] = useState<Rendered | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scrolls, setScrolls] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const leaveOnTab = useRef(false);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const mathRef = useRef<HTMLDivElement>(null);

  const renderNow = useCallback(() => {
    clearTimeout(timer.current);
    setRequested(mathInput(stateRef.current));
  }, []);

  const update = useCallback(
    (next: LatexState, now: boolean) => {
      stateRef.current = next;
      setState(next);
      clearTimeout(timer.current);
      if (now) renderNow();
      else timer.current = setTimeout(renderNow, RENDER_DELAY_MS);
    },
    [renderNow],
  );

  useEffect(() => {
    rendererPromise.then(setRenderer, (failure: unknown) =>
      setLoadError(`MathJax could not be loaded (${message(failure)}).`),
    );
    // A share link has been read; the address bar goes back to the plain page.
    if (start.fromLink) clearHash();
    boxRef.current?.focus();
    const onHash = () => {
      const tex = texFromHash(location.hash);
      if (tex === undefined) return;
      update({ ...stateRef.current, tex }, true);
      clearHash();
    };
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener('hashchange', onHash);
      clearTimeout(timer.current);
    };
  }, [start, update]);

  useEffect(() => {
    saveState(KEY, state);
  }, [state]);

  useEffect(() => {
    if (!requested) {
      setRendered(null);
      setError(null);
      return;
    }
    if (!renderer) return;
    if (sameInput(requested, rendered?.input ?? null)) {
      setError(null);
      return;
    }
    try {
      setRendered({ input: requested, svg: renderer.renderTex(requested.tex, requested.display) });
      setError(null);
    } catch (failure) {
      setError(message(failure));
    }
  }, [requested, renderer, rendered]);

  const scale = sizeScale(state.size);

  // The rendered SVG goes into the page as is; it follows the text color.
  useLayoutEffect(() => {
    const holder = mathRef.current;
    if (!holder) return;
    if (!rendered) {
      holder.replaceChildren();
      setScrolls(false);
      return;
    }
    const svg = rendered.svg.cloneNode(true) as SVGSVGElement;
    const box = viewBoxSize(svg);
    svg.removeAttribute('role');
    svg.setAttribute('aria-hidden', 'true');
    svg.removeAttribute('style');
    if (box) {
      // Sized in em of the preview's font times the size factor, not in ex of
      // whatever font is around it.
      svg.setAttribute('width', `${(box.width / 1000) * scale}em`);
      svg.setAttribute('height', `${(box.height / 1000) * scale}em`);
    }
    holder.replaceChildren(svg);
    const scroller = holder.parentElement;
    setScrolls(!!scroller && scroller.scrollWidth > scroller.clientWidth);
  }, [rendered, scale]);

  useEffect(() => {
    const onResize = () => {
      const scroller = mathRef.current?.parentElement;
      setScrolls(!!scroller && scroller.scrollWidth > scroller.clientWidth);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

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

  /** An SVG of the text box as it is now, rendered again if the preview is behind. */
  const currentSvg = (): SVGSVGElement | null => {
    const input = mathInput(stateRef.current);
    if (!input) {
      toast.show('Nothing rendered yet');
      return null;
    }
    if (!renderer) {
      toast.show(loadError ?? 'MathJax is still loading');
      return null;
    }
    if (rendered && sameInput(rendered.input, input) && !error) return rendered.svg;
    renderNow();
    try {
      return renderer.renderTex(input.tex, input.display);
    } catch (failure) {
      toast.show(`The equation has an error: ${message(failure)}`);
      return null;
    }
  };

  const downloadSvg = () => {
    const svg = currentSvg();
    if (!svg) return;
    downloadText(svgDownload(svg, scale), 'equation.svg', 'image/svg+xml');
  };

  const downloadPng = () => {
    const svg = currentSvg();
    if (!svg) return;
    const size = pngDownloadSize(svg, scale);
    if (size && !fitsCanvas(size)) {
      toast.show(
        `Too large for a PNG (${size.width} × ${size.height} px). Download the SVG instead.`,
      );
      return;
    }
    pngDownload(svg, scale).then(
      (png) => downloadBlob(png, 'equation.png'),
      (failure: unknown) => toast.show(`PNG download failed: ${message(failure)}`),
    );
  };

  const copy = async (text: string, what: string) => {
    if (!text) {
      toast.show('Nothing to copy');
      return;
    }
    toast.show((await copyText(text)) ? `${what} copied` : 'Clipboard unavailable');
  };

  const tex = state.tex.trim();
  const current = mathInput(state);
  const stale = !!rendered && (!sameInput(rendered.input, current) || error !== null);
  const shown = rendered && !error ? rendered.svg : null;
  const box = shown ? viewBoxSize(shown) : null;
  // A no-break space keeps the caption's line, so the buttons below do not
  // move when it fills in. It stays empty while there is an error, since
  // nothing can be downloaded then.
  let caption = '\u00a0';
  if (shown && box) {
    const pt = pointSize(box, scale);
    const px = pngDownloadSize(shown, scale);
    caption = `${pt.width.toFixed(1)} × ${pt.height.toFixed(1)} pt`;
    if (px) caption += ` · PNG ${px.width} × ${px.height} px at ${PNG_DPI} dpi`;
  }
  let placeholder: string | null = null;
  if (!rendered) {
    if (loadError) placeholder = null;
    else if (current && !renderer) placeholder = 'Loading MathJax…';
    else if (!error) placeholder = 'Rendered output will show up here.';
  }

  const settings = (
    <>
      <TextAreaField
        label="LaTeX"
        mono
        rows={6}
        value={state.tex}
        onInput={(value) => update({ ...state, tex: value }, false)}
        onKeyDown={onKeyDown}
        inputRef={boxRef}
        spellcheck={false}
        autoComplete="off"
        placeholder="\int_a^b \frac{1}{x}\,dx = \ln\frac{b}{a}"
        hint="Renders after a short pause, or right away with Ctrl+Enter (⌘+Enter on a Mac). Tab inserts two spaces; press Esc and then Tab to move on."
      />
      <SelectField
        label="Size"
        value={state.size}
        options={SIZES}
        onChange={(size) => update({ ...state, size }, true)}
      />
      <CheckboxField
        label="Inline (text style)"
        checked={state.inline}
        onChange={(inline) => update({ ...state, inline }, true)}
      />
    </>
  );

  return (
    <PageShell title={meta.name} description="Type LaTeX and see it rendered.">
      <ToolColumns settings={settings}>
        <PreviewPanel caption={caption} label="Preview">
          <div
            class={stale ? 'latex-output latex-stale' : 'latex-output'}
            role={rendered ? 'img' : undefined}
            aria-label={rendered?.input.tex}
            tabIndex={scrolls ? 0 : undefined}
          >
            <div class="latex-math" ref={mathRef} />
            {placeholder && <span class="ui-muted latex-placeholder">{placeholder}</span>}
          </div>
        </PreviewPanel>
        <p class="ui-error latex-error" id={ERROR_ID} aria-live="polite">
          {loadError ?? error}
        </p>
        <div class="ui-actions">
          <Button variant="primary" onClick={downloadSvg}>
            Download SVG
          </Button>
          <Button onClick={downloadPng}>Download PNG</Button>
          <Button onClick={() => void copy(tex, 'LaTeX')}>Copy LaTeX</Button>
          <Button onClick={() => void copy(tex && shareLink(state.tex, location), 'Share link')}>
            Share link
          </Button>
        </div>
      </ToolColumns>
      <p class="ui-muted latex-credit">
        Rendering uses MathJax and mhchemParser (<a href={apacheLicense}>Apache License 2.0</a>).
      </p>
      <Toast state={toast} />
    </PageShell>
  );
}
