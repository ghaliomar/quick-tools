import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { copyPng, copyText } from '../../shared/clipboard';
import { downloadBlob } from '../../shared/download';
import { drawingPng, epsBlob, pdfBlob } from '../../shared/export';
import { defaultStorage, readJson, saveState } from '../../shared/storage';
import {
  Button,
  CheckboxField,
  ColorField,
  NumberField,
  PageShell,
  PreviewPanel,
  SelectField,
  TextField,
  Toast,
  ToolColumns,
  useToast,
} from '../../ui';
import { encode } from './encode';
import { FORMAT_ORDER, FORMATS, takesAddon } from './formats';
import { ADDON_HINT, EXAMPLES, HINTS } from './hints';
import { LabelSheet } from './LabelSheet';
import { layout } from './layout';
import { MessageList } from './MessageList';
import { barcodeReport, magnification } from './report';
import meta from './meta';
import {
  barcodeDrawing,
  baseName,
  copyValue,
  epsFile,
  pdfFile,
  pngOptions,
  previewSvg,
  svgFile,
  type Barcode,
} from './output';
import {
  BATCH_KEY,
  DPI_CHOICES,
  parseSaved,
  savedList,
  STORAGE_KEY,
  toSaved,
  type BarcodeState,
  type Dpi,
  type Size,
} from './state';
import { isRejected, type Format } from './types';
import './barcode.css';

const FORMAT_OPTIONS = FORMAT_ORDER.map((f) => ({ value: f, label: FORMATS[f].name }));
const DPI_OPTIONS = DPI_CHOICES.map((d) => ({
  value: d,
  label: d === 96 ? '96 dpi (screen)' : `${d} dpi`,
}));
const TEXT_FORMATS: readonly Format[] = ['code128', 'code39', 'gs1128'];

/** The stored label list, or null when there is none. */
function storedList(): string | null {
  try {
    return defaultStorage()?.getItem(BATCH_KEY) ?? null;
  } catch {
    return null;
  }
}

function startState(): { state: BarcodeState; list: string } {
  const saved = readJson(STORAGE_KEY);
  const state = parseSaved(saved, navigator.language || '');
  return { state, list: savedList(storedList(), saved) };
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function App() {
  const toast = useToast();
  const [start] = useState(startState);
  const [state, setState] = useState(start.state);
  const [list, setList] = useState(start.list);
  const dataRef = useRef<HTMLInputElement>(null);

  const set = (patch: Partial<BarcodeState>) => setState((s) => ({ ...s, ...patch }));
  const { format } = state;
  const F = FORMATS[format];
  const value = state.data[format] ?? EXAMPLES[format];
  const stored = state.sizes[format];
  const sizeX = stored?.x ?? F.x;
  const sizeH = stored?.h ?? F.h;
  const size = useMemo<Size>(() => ({ x: sizeX, h: sizeH }), [sizeX, sizeH]);
  const addon = state.addon[format] ?? '';
  const bg = state.transparent ? null : state.bg;

  const enc = useMemo(
    () =>
      value
        ? // Code 128 keeps spaces as typed; the other formats ignore spaces around the value.
          encode(format, format === 'code128' ? value : value.trim(), {
            c39check: state.c39check,
            addon: takesAddon(format) ? addon.trim() : '',
          })
        : null,
    [format, value, addon, state.c39check],
  );

  const barcode = useMemo<Barcode | null>(() => {
    if (!enc || isRejected(enc)) return null;
    const lay = layout(format, enc, {
      height: size.h / size.x,
      showText: state.showText,
      quiet: state.quiet,
      bearer: state.bearer,
    });
    return { format, enc, lay, x: size.x, fg: state.fg, bg };
  }, [enc, format, size.h, size.x, state.showText, state.quiet, state.bearer, state.fg, bg]);

  const report = useMemo(
    () =>
      barcode
        ? barcodeReport(barcode, {
            h: size.h,
            quiet: state.quiet,
            bearer: state.bearer,
            dpi: state.dpi,
            transparent: state.transparent,
            bgHex: state.bg,
          })
        : null,
    [barcode, size.h, state.quiet, state.bearer, state.dpi, state.transparent, state.bg],
  );

  useEffect(() => {
    saveState(STORAGE_KEY, toSaved(state, value, size));
  }, [state, value, size.x, size.h]);

  useEffect(() => {
    if (window.matchMedia('(min-width: 801px)').matches) dataRef.current?.focus();
  }, []);

  const setValue = (text: string) => set({ data: { ...state.data, [format]: text } });
  const setSize = (next: Partial<Size>) =>
    set({ sizes: { ...state.sizes, [format]: { ...size, ...next } } });
  const applyFix = (fix: string) => {
    setValue(fix);
    dataRef.current?.focus();
  };
  const standardSize = () => {
    const sizes = Object.fromEntries(
      Object.entries(state.sizes).filter(([f]) => f !== format),
    ) as BarcodeState['sizes'];
    set({ sizes });
  };

  const rejected = enc && isRejected(enc) ? enc : null;
  const addonError = rejected?.field === 'addon' ? rejected.error : undefined;
  const dataError = rejected && rejected.field !== 'addon' ? rejected : null;

  const download = (kind: 'svg' | 'png' | 'pdf' | 'eps') => {
    if (!barcode) return;
    const name = baseName(barcode) + '.' + kind;
    if (kind === 'svg') {
      downloadBlob(new Blob([svgFile(barcode)], { type: 'image/svg+xml' }), name);
    } else if (kind === 'pdf') {
      downloadBlob(pdfBlob(pdfFile(barcode)), name);
    } else if (kind === 'eps') {
      downloadBlob(epsBlob(epsFile(barcode)), name);
    } else {
      drawingPng(
        barcodeDrawing(barcode.lay, barcode.fg, barcode.bg),
        pngOptions(barcode.x, state.dpi),
      ).then(
        (png) => downloadBlob(png, name),
        (failure: unknown) => toast.show(message(failure)),
      );
    }
  };

  const copyImage = async () => {
    if (!barcode) return;
    const png = drawingPng(
      barcodeDrawing(barcode.lay, barcode.fg, barcode.bg),
      pngOptions(barcode.x, state.dpi),
    );
    const result = await copyPng(png);
    toast.show(
      result === 'copied'
        ? 'Image copied'
        : result === 'unsupported'
          ? 'Copying images isn’t supported in this browser'
          : 'Couldn’t copy the image. Try the PNG download.',
    );
  };

  const copyEncoded = async () => {
    if (!barcode) return;
    toast.show((await copyText(copyValue(barcode.enc))) ? 'Value copied' : 'Clipboard unavailable');
  };

  const noPng = !barcode || !!report?.pngTooBig;

  const settings = (
    <>
      <SelectField
        label="Format"
        value={format}
        options={FORMAT_OPTIONS}
        onChange={(f) => set({ format: f })}
      />
      <TextField
        label="Content"
        id="bc-data"
        mono
        inputRef={dataRef}
        value={value}
        onInput={setValue}
        placeholder={'e.g. ' + EXAMPLES[format]}
        inputMode={TEXT_FORMATS.includes(format) ? 'text' : 'numeric'}
        autoComplete="off"
        spellcheck={false}
        hint={HINTS[format]}
        error={dataError?.error}
      />
      {dataError?.fix !== undefined && (
        <div class="ui-actions bc-fix-row">
          <Button onClick={() => applyFix(dataError.fix ?? '')}>Use {dataError.fix}</Button>
        </div>
      )}
      {takesAddon(format) && (
        <TextField
          label="Add-on (optional)"
          id="bc-addon"
          value={addon}
          onInput={(text) => set({ addon: { ...state.addon, [format]: text } })}
          inputMode="numeric"
          autoComplete="off"
          spellcheck={false}
          placeholder="2 or 5 digits"
          hint={ADDON_HINT}
          error={addonError}
        />
      )}
      {format === 'code39' && (
        <CheckboxField
          label="Add a mod 43 check character"
          checked={state.c39check}
          onChange={(c39check) => set({ c39check })}
        />
      )}
      {format === 'itf14' && (
        <CheckboxField
          label="Bearer bars (frame)"
          checked={state.bearer}
          onChange={(bearer) => set({ bearer })}
        />
      )}

      <h2 class="bc-heading">Size and look</h2>
      <div class="bc-pair">
        <NumberField
          label="Bar width (X)"
          id="bc-xdim"
          unit="mm"
          min={0.05}
          max={5}
          step={0.001}
          value={size.x}
          onChange={(x) => setSize({ x })}
          hint={magnification(format, size.x) || undefined}
        />
        <NumberField
          label="Bar height"
          id="bc-height"
          unit="mm"
          min={1}
          max={500}
          step={0.01}
          value={size.h}
          onChange={(h) => setSize({ h })}
        />
      </div>
      <div class="ui-actions">
        <Button onClick={standardSize}>Standard size</Button>
      </div>
      <div class="bc-checks">
        <CheckboxField
          label="Show the digits or text"
          checked={state.showText}
          onChange={(showText) => set({ showText })}
        />
        <CheckboxField
          label="Include the blank margins scanners need"
          checked={state.quiet}
          onChange={(quiet) => set({ quiet })}
        />
      </div>
      <div class="bc-pair">
        <ColorField label="Bars" value={state.fg} onChange={(fg) => set({ fg })} />
        <ColorField
          label="Background"
          value={state.bg}
          onChange={(b) => set({ bg: b })}
          disabled={state.transparent}
        />
      </div>
      <div class="bc-checks">
        <CheckboxField
          label="Transparent background"
          checked={state.transparent}
          onChange={(transparent) => set({ transparent })}
        />
        <Button
          variant="text"
          onClick={() => set({ fg: '#000000', bg: '#ffffff', transparent: false })}
        >
          Black on white
        </Button>
      </div>
      <SelectField<Dpi>
        label="PNG resolution"
        value={state.dpi}
        options={DPI_OPTIONS}
        onChange={(dpi) => set({ dpi })}
        hint={report?.pxinfo || undefined}
      />
    </>
  );

  return (
    <PageShell
      title={meta.name}
      description="Barcodes and label sheets, drawn to each format's specification at print size."
    >
      <ToolColumns settings={settings} settingsLabel="Barcode settings">
        <PreviewPanel caption={report?.info} label="Preview">
          {barcode ? (
            <div
              class={state.transparent ? 'bc-preview bc-transparent' : 'bc-preview'}
              // The SVG is built from escaped text; see svgMarkup.
              dangerouslySetInnerHTML={{ __html: previewSvg(barcode) }}
            />
          ) : (
            <span class="ui-muted">The barcode shows up here.</span>
          )}
        </PreviewPanel>
        <MessageList messages={report?.messages ?? []} onFix={applyFix} live />
        <div class="ui-actions">
          <Button variant="primary" disabled={!barcode} onClick={() => download('svg')}>
            Download SVG
          </Button>
          <Button disabled={noPng} onClick={() => download('png')}>
            Download PNG
          </Button>
          <Button disabled={!barcode} onClick={() => download('pdf')}>
            Download PDF
          </Button>
          <Button disabled={!barcode} onClick={() => download('eps')}>
            Download EPS
          </Button>
          <Button disabled={noPng} onClick={() => void copyImage()}>
            Copy image
          </Button>
          <Button disabled={!barcode} onClick={() => void copyEncoded()}>
            Copy value
          </Button>
        </div>
        <p class="ui-muted bc-note">
          SVG, PDF and EPS files are at the exact print size. Print them at 100% (not “fit to page”)
          and scan a test print before printing many.
        </p>
      </ToolColumns>
      <LabelSheet state={state} set={set} size={size} list={list} setList={setList} toast={toast} />
      <Toast state={toast} />
    </PageShell>
  );
}
