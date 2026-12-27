import { useEffect, useMemo, useState } from 'preact/hooks';
import { downloadBlob } from '../../shared/download';
import { pdfBlob, pdfDocument, type PdfPage } from '../../shared/export';
import { saveText } from '../../shared/storage';
import {
  Button,
  CheckboxField,
  NumberField,
  SelectField,
  TextAreaField,
  type ToastState,
} from '../../ui';
import { MessageList } from './MessageList';
import { colorWarnings } from './report';
import { PRODUCER } from './output';
import {
  LineEncoder,
  planSheet,
  sheetFileName,
  sheetPage,
  sheetPreset,
  sheetReport,
  SHEETS,
  type Paper,
  type SheetGeometry,
  type SheetInput,
  type SheetPlan,
} from './sheet';
import { BATCH_KEY, type BarcodeState, type Size } from './state';

const SHEET_OPTIONS = [
  ...SHEETS.map((s) => ({ value: s.id, label: s.label })),
  { value: 'custom', label: 'Custom' },
];
const PAPER_OPTIONS: { value: Paper; label: string }[] = [
  { value: 'a4', label: 'A4 (210 × 297 mm)' },
  { value: 'letter', label: 'US Letter (8½ × 11 in)' },
];

type Numeric = Exclude<keyof SheetGeometry, 'paper'>;

interface GeometryField {
  key: Numeric;
  label: string;
  min: number;
  max?: number;
  step: number;
  unit?: string;
}

/** The layout fields, in pairs: one row of the grid each. */
const GEOMETRY_PAIRS: readonly (readonly [GeometryField, GeometryField])[] = [
  [
    { key: 'cols', label: 'Labels across', min: 1, max: 50, step: 1 },
    { key: 'rows', label: 'Labels down', min: 1, max: 100, step: 1 },
  ],
  [
    { key: 'lw', label: 'Label width', min: 5, step: 0.01, unit: 'mm' },
    { key: 'lh', label: 'Label height', min: 5, step: 0.01, unit: 'mm' },
  ],
  [
    { key: 'mt', label: 'Top margin', min: 0, step: 0.01, unit: 'mm' },
    { key: 'ml', label: 'Left margin', min: 0, step: 0.01, unit: 'mm' },
  ],
  [
    { key: 'gx', label: 'Gap across', min: 0, step: 0.01, unit: 'mm' },
    { key: 'gy', label: 'Gap down', min: 0, step: 0.01, unit: 'mm' },
  ],
];

export interface LabelSheetProps {
  state: BarcodeState;
  set: (patch: Partial<BarcodeState>) => void;
  /** Bar width and height set for the current format. */
  size: Size;
  list: string;
  setList: (list: string) => void;
  toast: ToastState;
}

/** Waits for the next task, so the page can draw between pages of a long sheet. */
const nextTask = () => new Promise<void>((done) => setTimeout(done, 0));

export function LabelSheet({ state, set, size, list, setList, toast }: LabelSheetProps) {
  const [encoder] = useState(() => new LineEncoder());
  const input = useMemo<SheetInput>(
    () => ({
      format: state.format,
      geometry: state.geometry,
      sizes: size,
      list,
      copies: state.copies,
      startAt: state.startAt,
      skipBad: state.skipBad,
      showText: state.showText,
      bearer: state.bearer,
      c39check: state.c39check,
    }),
    [
      state.format,
      state.geometry,
      size,
      list,
      state.copies,
      state.startAt,
      state.skipBad,
      state.showText,
      state.bearer,
      state.c39check,
    ],
  );
  // The list is checked (and saved) after a pause in typing rather than on every key.
  const [checked, setChecked] = useState(input);
  const [saveFailed, setSaveFailed] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);

  const saveList = (text: string) => {
    const saved = saveText(BATCH_KEY, text, { removeOnFailure: true });
    setSaveFailed(!saved && text.length > 0);
  };

  useEffect(() => {
    if (input === checked) return;
    const timer = setTimeout(
      () => {
        setChecked(input);
        saveList(input.list);
      },
      input.list.length > 20000 ? 400 : 200,
    );
    return () => clearTimeout(timer);
  }, [input, checked]);

  const plan = useMemo(() => planSheet(checked, encoder), [checked]);
  const preset = sheetPreset(state.sheet);
  const sheetName = preset ? (preset.label.split(' · ')[0] ?? '') : 'custom labels';
  const report = sheetReport(plan, {
    sheetName,
    listEmpty: !checked.list.trim(),
    skipBad: checked.skipBad,
    colorWarnings: colorWarnings(state.fg, state.bg, state.transparent),
    saveFailed,
  });
  // Errors in the list go under the list; layout errors stay with the other messages.
  const listErrors = plan.geomError ? [] : report.messages.filter((m) => m.kind === 'error');
  const others = plan.geomError
    ? report.messages
    : report.messages.filter((m) => m.kind !== 'error');

  const setGeometry = (patch: Partial<SheetGeometry>) =>
    set({ geometry: { ...state.geometry, ...patch }, sheet: 'custom' });
  const chooseSheet = (id: string) => {
    const chosen = sheetPreset(id);
    set(chosen ? { sheet: id, geometry: { ...chosen.geometry } } : { sheet: id });
  };

  const build = async (current: SheetPlan) => {
    const bg = state.transparent ? null : state.bg;
    const style = { fg: state.fg, bg, outlines: state.outlines };
    const pages: PdfPage[] = [];
    for (let page = 0; page < current.pages; page++) {
      pages.push(sheetPage(current, page, style));
      if (current.pages > 1) {
        setProgress(`Building page ${page + 1} of ${current.pages}…`);
        await nextTask();
      }
    }
    return pdfDocument(pages, { producer: PRODUCER, helvetica: true });
  };

  const downloadSheet = async () => {
    if (progress !== null) return;
    // Check and save the list as it is now, so a click right after typing uses the latest list.
    setChecked(input);
    saveList(input.list);
    const current = planSheet(input, encoder);
    if (current.blocked || !current.labels) return;
    setProgress('');
    try {
      const pdf = await build(current);
      downloadBlob(pdfBlob(pdf), sheetFileName(current.format));
    } catch (failure) {
      toast.show(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setProgress(null);
    }
  };

  return (
    <section class="bc-sheet" aria-labelledby="bc-sheet-heading">
      <h2 class="bc-heading" id="bc-sheet-heading">
        Label sheet
      </h2>
      <div class="bc-sheet-columns">
        <div class="bc-sheet-list">
          <TextAreaField
            label="Values, one per line"
            id="bc-batch"
            // The status line below is the only part of the sheet that is announced.
            announce={false}
            mono
            rows={8}
            value={list}
            onInput={setList}
            spellcheck={false}
            autoComplete="off"
            hint="Uses the format, sizes, colors and text setting above. For EAN-13, UPC-A and UPC-E, a 2- or 5-digit add-on can follow the number after a space."
            error={
              listErrors.length
                ? listErrors.map((m, i) => (
                    <span class="bc-error-line" key={i}>
                      {m.text}
                    </span>
                  ))
                : undefined
            }
          />
        </div>
        <div class="bc-sheet-layout">
          <SelectField
            label="Sheet"
            id="bc-sheet"
            value={state.sheet}
            options={SHEET_OPTIONS}
            onChange={chooseSheet}
          />
          <SelectField<Paper>
            label="Page"
            id="bc-paper"
            value={state.geometry.paper}
            options={PAPER_OPTIONS}
            onChange={(paper) => setGeometry({ paper })}
          />
          <div class="bc-grid">
            {GEOMETRY_PAIRS.flat().map((f) => (
              <NumberField
                key={f.key}
                label={f.label}
                id={`bc-${f.key}`}
                nullable
                min={f.min}
                max={f.max}
                step={f.step}
                unit={f.unit}
                value={state.geometry[f.key]}
                onChange={(v) => setGeometry({ [f.key]: v })}
              />
            ))}
            <NumberField
              label="Copies of each value"
              id="bc-copies"
              min={1}
              step={1}
              value={state.copies}
              onChange={(copies) => set({ copies })}
            />
            <NumberField
              label="Start at label"
              id="bc-start"
              min={1}
              step={1}
              value={state.startAt}
              onChange={(startAt) => set({ startAt })}
            />
          </div>
          <div class="bc-checks">
            <CheckboxField
              label="Skip lines with errors"
              checked={state.skipBad}
              onChange={(skipBad) => set({ skipBad })}
            />
            <CheckboxField
              label="Draw label outlines (for a test print)"
              checked={state.outlines}
              onChange={(outlines) => set({ outlines })}
            />
          </div>
        </div>
      </div>
      <MessageList messages={others} />
      <p class="ui-visually-hidden" id="bc-sheet-status" aria-live="polite">
        {report.status}
      </p>
      <div class="ui-actions">
        <Button
          variant="primary"
          // aria-disabled while building keeps focus on the button.
          disabled={progress === null && plan.blocked}
          aria-disabled={progress !== null ? 'true' : undefined}
          onClick={() => void downloadSheet()}
        >
          {progress || 'Download label sheet (PDF)'}
        </Button>
      </div>
    </section>
  );
}
