import { useEffect, useMemo, useState } from 'preact/hooks';
import { copyText } from '../../shared/clipboard';
import { downloadBlob } from '../../shared/download';
import { drawingPng, pdfBlob, svgBlob } from '../../shared/export';
import { readHash, shareUrl, writeHash } from '../../shared/hash';
import { loadState, saveState, storageKey } from '../../shared/storage';
import {
  Button,
  CheckboxField,
  ColorField,
  NumberField,
  PageShell,
  PreviewPanel,
  SelectField,
  Toast,
  ToolColumns,
  useToast,
  type SelectOption,
} from '../../ui';
import { buildSheet } from './geometry';
import meta from './meta';
import { fileName, paperDrawing, paperPdf, paperSvg, pngSize, pngTooBig } from './output';
import { previewMarkup } from './preview';
import {
  DPI_CHOICES,
  defaultSettings,
  fromHash,
  hashHasSettings,
  LINE_RULES,
  lengthLimits,
  numberLimits,
  PAPER_TYPES,
  parseSaved,
  toHash,
  usesWholeCells,
  type Dpi,
  type LengthKey,
  type NumberKey,
  type PaperType,
  type Settings,
} from './settings';
import { formatLength, fromUnit, PAGE_PRESETS, toUnit, type PageId } from './units';
import './graphpaper.css';

const STORAGE_KEY = storageKey('graphpaper');

function startState(): Settings {
  const language = navigator.language || '';
  const saved = loadState(STORAGE_KEY, defaultSettings(language), (v) => parseSaved(v, language));
  const hash = readHash();
  return hashHasSettings(hash) ? fromHash(saved, hash) : saved;
}

const TYPE_OPTIONS: SelectOption<PaperType>[] = PAPER_TYPES.map((t) => ({
  value: t.id,
  label: t.label,
}));

const PAGE_OPTIONS: SelectOption<PageId>[] = [
  ...Object.entries(PAGE_PRESETS).map(([id, p]) => ({ value: id as PageId, label: p.label })),
  { value: 'custom', label: 'Custom size' },
];

const DPI_OPTIONS: SelectOption<Dpi>[] = DPI_CHOICES.map((d) => ({ value: d, label: `${d} dpi` }));

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

type Set = (patch: Partial<Settings>) => void;

interface FieldProps {
  s: Settings;
  set: Set;
  label: string;
  hint?: string;
}

/** A length setting, shown and typed in the page's units and kept in millimetres. */
function LengthField({ s, set, label, hint, prop }: FieldProps & { prop: LengthKey }) {
  const [min, max] = lengthLimits(prop);
  const step = s.units === 'in' ? 0.0001 : 0.01;
  return (
    <NumberField
      label={label}
      hint={hint}
      unit={s.units}
      min={toUnit(min, s.units)}
      max={toUnit(max, s.units)}
      step={step}
      value={toUnit(s[prop], s.units)}
      onChange={(v) => {
        // Keep the stored value when the field shows it unchanged, so a value
        // set in the other unit is not rounded.
        if (v !== toUnit(s[prop], s.units)) set({ [prop]: fromUnit(v, s.units) });
      }}
    />
  );
}

/** A plain number setting. */
function CountField({
  s,
  set,
  label,
  hint,
  prop,
  unit,
}: FieldProps & { prop: NumberKey; unit?: string }) {
  const limits = numberLimits(prop);
  return (
    <NumberField
      label={label}
      hint={hint}
      unit={unit}
      {...limits}
      value={s[prop]}
      onChange={(v) => set({ [prop]: v })}
    />
  );
}

/** The settings that belong to one paper type. */
function TypeFields({ s, set }: { s: Settings; set: Set }) {
  const p = { s, set };
  switch (s.type) {
    case 'grid':
      return (
        <div class="gp-pair">
          <LengthField {...p} label="Cell size" prop="gridSpacing" />
          <CountField
            {...p}
            label="Heavier line every"
            prop="gridMajor"
            unit="cells"
            hint="0 for none"
          />
        </div>
      );
    case 'dots':
      return (
        <div class="gp-pair">
          <LengthField {...p} label="Dot spacing" prop="dotSpacing" />
          <CountField {...p} label="Dot size" prop="dotSize" unit="pt" />
        </div>
      );
    case 'hex':
      return (
        <div class="gp-pair">
          <LengthField {...p} label="Side length" prop="hexSide" />
          <SelectField
            label="Hexagon top"
            value={s.hexTop}
            options={[
              { value: 'flat', label: 'Flat' },
              { value: 'pointy', label: 'Pointed' },
            ]}
            onChange={(hexTop) => set({ hexTop })}
          />
        </div>
      );
    case 'iso':
      return (
        <div class="gp-pair">
          <LengthField {...p} label="Triangle side" prop="isoSpacing" />
          <SelectField
            label="Draw"
            value={s.isoStyle}
            options={[
              { value: 'lines', label: 'Lines' },
              { value: 'dots', label: 'Dots' },
            ]}
            onChange={(isoStyle) => set({ isoStyle })}
          />
          {s.isoStyle === 'dots' && <CountField {...p} label="Dot size" prop="dotSize" unit="pt" />}
        </div>
      );
    case 'axes':
      return (
        <>
          <div class="gp-pair">
            <LengthField {...p} label="Cell size" prop="axesSpacing" />
            <CountField
              {...p}
              label="Heavier line every"
              prop="axesMajor"
              unit="cells"
              hint="0 for none"
            />
          </div>
          <CheckboxField
            label="Origin in the center"
            checked={s.originCentered}
            onChange={(originCentered) => set({ originCentered })}
          />
          {!s.originCentered && (
            <div class="gp-pair">
              <CountField {...p} label="Origin from the left" prop="originX" unit="cells" />
              <CountField {...p} label="Origin from the bottom" prop="originY" unit="cells" />
            </div>
          )}
          <CheckboxField
            label="Numbers on the axes"
            checked={s.numbers}
            onChange={(numbers) => set({ numbers })}
          />
          {s.numbers && <CountField {...p} label="Number every" prop="numberEvery" unit="cells" />}
        </>
      );
    case 'lined':
      return (
        <>
          <div class="gp-pair">
            <SelectField
              label="Ruling"
              value={s.lineRule}
              options={[
                ...(['wide', 'college', 'narrow'] as const).map((r) => ({
                  value: r,
                  label: `${r[0]?.toUpperCase()}${r.slice(1)}, ${formatLength(LINE_RULES[r], s.units)}`,
                })),
                { value: 'custom', label: 'Custom' },
              ]}
              onChange={(lineRule) => set({ lineRule })}
            />
            {s.lineRule === 'custom' && (
              <LengthField {...p} label="Line spacing" prop="lineSpacing" />
            )}
          </div>
          <CheckboxField
            label="Margin line"
            checked={s.marginLine}
            onChange={(marginLine) => set({ marginLine })}
          />
          {s.marginLine && (
            <LengthField
              {...p}
              label="Margin line from the left"
              prop="marginLineAt"
              hint="Measured from the left page margin"
            />
          )}
        </>
      );
    case 'cornell':
      return (
        <div class="gp-pair">
          <LengthField {...p} label="Line spacing" prop="cornellSpacing" />
          <LengthField {...p} label="Cue column width" prop="cueWidth" />
          <LengthField {...p} label="Summary height" prop="summaryHeight" />
        </div>
      );
    case 'eng':
      return (
        <div class="gp-pair">
          <SelectField<5 | 10>
            label="Cells per inch"
            value={s.engCells}
            options={[
              { value: 5, label: '5' },
              { value: 10, label: '10' },
            ]}
            onChange={(engCells) => set({ engCells })}
          />
          <LengthField {...p} label="Header strip" prop="engHeader" hint="0 for none" />
        </div>
      );
    case 'music':
      return (
        <div class="gp-pair">
          <NumberField
            label="Staves per page"
            nullable
            min={1}
            max={100}
            step={1}
            placeholder="As many as fit"
            value={s.staves}
            onChange={(staves) => set({ staves })}
          />
          <LengthField
            {...p}
            label="Staff height"
            prop="staffHeight"
            hint="Top line to bottom line"
          />
          <LengthField {...p} label="Gap between staves" prop="staffGap" />
        </div>
      );
    case 'polar':
      return (
        <div class="gp-pair">
          <LengthField {...p} label="Ring spacing" prop="ringSpacing" />
          <CountField {...p} label="Spokes every" prop="spokeAngle" unit="°" />
          <CountField
            {...p}
            label="Heavier ring every"
            prop="ringMajor"
            unit="rings"
            hint="0 for none"
          />
        </div>
      );
    case 'log':
      return (
        <div class="gp-pair">
          <CountField {...p} label="Decades across" prop="logX" hint="0 for a linear axis" />
          <CountField {...p} label="Decades up" prop="logY" hint="0 for a linear axis" />
          {(s.logX === 0 || s.logY === 0) && (
            <CountField {...p} label="Linear divisions" prop="logLinear" />
          )}
        </div>
      );
  }
}

/** Which line settings a paper type uses, and what to call them. */
function lineLabels(s: Settings): { minor?: string; major?: string; dots: boolean } {
  switch (s.type) {
    case 'dots':
      return { dots: true };
    case 'hex':
      return { minor: 'Line', dots: false };
    case 'iso':
      return s.isoStyle === 'dots' ? { dots: true } : { minor: 'Line', dots: false };
    case 'music':
      return { major: 'Staff line', dots: false };
    case 'lined':
      return { minor: 'Line', major: 'Margin line', dots: false };
    case 'cornell':
      return { minor: 'Line', major: 'Divider', dots: false };
    default:
      return { minor: 'Minor line', major: 'Major line', dots: false };
  }
}

export function App() {
  const toast = useToast();
  const [s, setState] = useState(startState);
  const set: Set = (patch) => setState((prev) => ({ ...prev, ...patch }));

  useEffect(() => {
    saveState(STORAGE_KEY, s);
    writeHash(toHash(s));
  }, [s]);

  useEffect(() => {
    const onHash = () => {
      const hash = readHash();
      if (hashHasSettings(hash)) setState((prev) => fromHash(prev, hash));
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const sheet = useMemo(() => buildSheet(s), [s]);
  const drawing = useMemo(() => paperDrawing(sheet, s), [sheet, s]);
  const preview = useMemo(() => previewMarkup(sheet, drawing), [sheet, drawing]);
  const png = pngSize(sheet, s.dpi);
  const tooBig = pngTooBig(png);
  const blocked = !!sheet.error;
  const labels = lineLabels(s);

  const download = (kind: 'pdf' | 'svg' | 'png') => {
    if (blocked) return;
    const name = fileName(s, kind);
    try {
      if (kind === 'pdf') downloadBlob(pdfBlob(paperPdf(sheet, drawing, s.copies)), name);
      else if (kind === 'svg') downloadBlob(svgBlob(paperSvg(drawing, s)), name);
      else {
        drawingPng(drawing, { scale: s.dpi / 25.4, dpi: s.dpi }).then(
          (blob) => downloadBlob(blob, name),
          (failure: unknown) => toast.show(message(failure)),
        );
      }
    } catch (failure) {
      toast.show(message(failure));
    }
  };

  const share = async () => {
    const ok = await copyText(shareUrl(toHash(s)));
    toast.show(ok ? 'Share link copied' : 'Clipboard unavailable');
  };

  const p = { s, set };
  const custom = s.page === 'custom';

  const settings = (
    <>
      <SelectField
        label="Paper"
        value={s.type}
        options={TYPE_OPTIONS}
        onChange={(type) => set({ type })}
      />
      <TypeFields s={s} set={set} />
      {usesWholeCells(s.type) && (
        <CheckboxField
          label="Whole cells only"
          hint="Fits whole cells and centers them inside the margins"
          checked={s.wholeCells}
          onChange={(wholeCells) => set({ wholeCells })}
        />
      )}

      <h2 class="gp-heading">Page</h2>
      <div class="gp-pair">
        <SelectField
          label="Page size"
          value={s.page}
          options={PAGE_OPTIONS}
          onChange={(page) => set({ page })}
        />
        {!custom && (
          <SelectField
            label="Orientation"
            value={s.orientation}
            options={[
              { value: 'portrait', label: 'Portrait' },
              { value: 'landscape', label: 'Landscape' },
            ]}
            onChange={(orientation) => set({ orientation })}
          />
        )}
        <SelectField
          label="Units"
          value={s.units}
          options={[
            { value: 'mm', label: 'Millimetres' },
            { value: 'in', label: 'Inches' },
          ]}
          onChange={(units) => set({ units })}
        />
      </div>
      {custom && (
        <div class="gp-pair">
          <LengthField {...p} label="Width" prop="width" />
          <LengthField {...p} label="Height" prop="height" />
        </div>
      )}
      <CheckboxField
        label="A different margin on each side"
        checked={s.marginMode === 'each'}
        onChange={(each) =>
          set(
            each
              ? {
                  marginMode: 'each',
                  marginTop: s.margin,
                  marginRight: s.margin,
                  marginBottom: s.margin,
                  marginLeft: s.margin,
                }
              : { marginMode: 'all' },
          )
        }
      />
      {s.marginMode === 'all' ? (
        <LengthField {...p} label="Margins" prop="margin" />
      ) : (
        <div class="gp-pair">
          <LengthField {...p} label="Top margin" prop="marginTop" />
          <LengthField {...p} label="Right margin" prop="marginRight" />
          <LengthField {...p} label="Bottom margin" prop="marginBottom" />
          <LengthField {...p} label="Left margin" prop="marginLeft" />
        </div>
      )}

      <h2 class="gp-heading">Lines and colors</h2>
      <div class="gp-pair">
        {labels.minor && (
          <CountField {...p} label={`${labels.minor} weight`} prop="minorWeight" unit="pt" />
        )}
        {labels.major && (
          <CountField
            {...p}
            label={`${labels.major} weight`}
            prop="majorWeight"
            unit="pt"
            hint={s.type === 'axes' ? 'The axes are twice as heavy' : undefined}
          />
        )}
        {labels.minor && (
          <ColorField
            label={`${labels.minor} color`}
            value={s.minorColor}
            onChange={(minorColor) => set({ minorColor })}
          />
        )}
        {labels.dots && (
          <ColorField
            label="Dot color"
            value={s.majorColor}
            onChange={(majorColor) => set({ majorColor })}
          />
        )}
        {labels.major && (
          <ColorField
            label={`${labels.major} color`}
            value={s.majorColor}
            onChange={(majorColor) => set({ majorColor })}
          />
        )}
      </div>
      <div class="gp-checks">
        <CheckboxField
          label="Background color"
          checked={s.background !== null}
          onChange={(on) => set({ background: on ? '#ffffff' : null })}
        />
        <Button
          variant="text"
          onClick={() => set({ minorColor: '#c8c8c8', majorColor: '#969696' })}
        >
          Default line colors
        </Button>
      </div>
      {s.background !== null && (
        <ColorField
          label="Background"
          value={s.background}
          onChange={(background) => set({ background })}
        />
      )}
    </>
  );

  const caption = sheet.error ?? sheet.summary;

  return (
    <PageShell
      title={meta.name}
      description="Grid, dot, hex, isometric, lined, polar, log and music paper at its exact print size."
    >
      <ToolColumns settings={settings} settingsLabel="Paper settings">
        <PreviewPanel caption={<span class={sheet.error ? 'gp-error' : undefined}>{caption}</span>}>
          <div
            class="gp-preview"
            // Built from numbers and fixed text only; see previewMarkup.
            dangerouslySetInnerHTML={{ __html: preview }}
          />
        </PreviewPanel>
        {sheet.warning && (
          <p class="gp-warning" role="status">
            {sheet.warning}
          </p>
        )}
        <div class="gp-pair">
          <CountField {...p} label="Pages in the PDF" prop="copies" hint="Identical pages" />
          <SelectField<Dpi>
            label="PNG resolution"
            value={s.dpi}
            options={DPI_OPTIONS}
            onChange={(dpi) => set({ dpi })}
            hint={tooBig ? undefined : `${png.width} by ${png.height} px`}
            warning={
              tooBig ? 'Too large for a browser to draw. Choose a lower resolution.' : undefined
            }
          />
        </div>
        <div class="ui-actions">
          <Button variant="primary" disabled={blocked} onClick={() => download('pdf')}>
            Download PDF
          </Button>
          <Button disabled={blocked} onClick={() => download('svg')}>
            Download SVG
          </Button>
          <Button disabled={blocked || tooBig} onClick={() => download('png')}>
            Download PNG
          </Button>
          <Button onClick={() => void share()}>Share link</Button>
        </div>
        <p class="ui-muted gp-note">
          Print at 100% (“Actual size”), not “Fit to page”, which scales every spacing.
        </p>
      </ToolColumns>
      <Toast state={toast} />
    </PageShell>
  );
}
