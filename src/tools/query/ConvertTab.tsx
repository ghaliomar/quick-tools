import { useEffect, useMemo, useState } from 'preact/hooks';
import { copyText } from '../../shared/clipboard';
import { downloadText } from '../../shared/download';
import { readText, stripBom } from '../../shared/files';
import {
  Button,
  FileDrop,
  SelectField,
  TextAreaField,
  ToolColumns,
  type SelectOption,
  type ToastState,
} from '../../ui';
import type { DataFormat, FromFormat } from './convert';
import { CONVERT_ACCEPT } from './files';
import { baseName } from './names';

type ConvertModule = typeof import('./convert');

const LABELS: Record<DataFormat, string> = { json: 'JSON', yaml: 'YAML', toml: 'TOML' };
const TYPES: Record<DataFormat, string> = {
  json: 'application/json',
  yaml: 'application/yaml',
  toml: 'application/toml',
};

const FROM_OPTIONS: readonly SelectOption<FromFormat>[] = [
  { value: 'auto', label: 'Detect' },
  { value: 'json', label: 'JSON' },
  { value: 'yaml', label: 'YAML' },
  { value: 'toml', label: 'TOML' },
];

const TO_OPTIONS: readonly SelectOption<DataFormat>[] = [
  { value: 'json', label: 'JSON' },
  { value: 'yaml', label: 'YAML' },
  { value: 'toml', label: 'TOML' },
];

interface Output {
  text: string;
  detected: DataFormat | null;
  notes: string[];
  inputError?: string;
  outputError?: string;
}

const EMPTY: Output = { text: '', detected: null, notes: [] };

function convertWith(mod: ConvertModule, text: string, from: FromFormat, to: DataFormat): Output {
  if (!text.trim()) return EMPTY;
  let parsed;
  try {
    parsed = mod.parseData(text, from);
  } catch (e) {
    return { ...EMPTY, inputError: e instanceof Error ? e.message : String(e) };
  }
  const notes = [...parsed.notes];
  try {
    return { text: mod.writeData(parsed.value, to, notes), detected: parsed.format, notes };
  } catch (e) {
    return {
      ...EMPTY,
      detected: parsed.format,
      notes,
      outputError: e instanceof Error ? e.message : String(e),
    };
  }
}

export interface ConvertTabProps {
  active: boolean;
  from: FromFormat;
  to: DataFormat;
  onFrom: (from: FromFormat) => void;
  onTo: (to: DataFormat) => void;
  toast: ToastState;
}

export function ConvertTab({ active, from, to, onFrom, onTo, toast }: ConvertTabProps) {
  const [mod, setMod] = useState<ConvertModule | null>(null);
  const [text, setText] = useState('');
  const [fileBase, setFileBase] = useState('data');
  const [readError, setReadError] = useState<string | null>(null);

  // The YAML and TOML libraries load the first time the tab is shown.
  useEffect(() => {
    if (active && !mod) void import('./convert').then(setMod);
  }, [active, mod]);

  // Typing converts a moment after the last key, so long inputs do not slow the typing down.
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    if (settled === text) return;
    const timer = setTimeout(() => setSettled(text), text.length > 100_000 ? 400 : 150);
    return () => clearTimeout(timer);
  }, [text, settled]);
  const out = useMemo(
    () => (mod ? convertWith(mod, settled, from, to) : EMPTY),
    [mod, settled, from, to],
  );

  const openFile = async (file: File) => {
    try {
      const content = stripBom(await readText(file));
      setText(content);
      setSettled(content);
      setFileBase(baseName(file.name) || 'data');
      setReadError(null);
    } catch {
      setReadError(`Couldn’t read ${file.name}.`);
    }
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
    downloadText(out.text, `${fileBase}.${to}`, TYPES[to]);
  };

  const settings = (
    <>
      <TextAreaField
        label="Input"
        value={text}
        onInput={(value) => {
          setText(value);
          setReadError(null);
        }}
        error={out.inputError ?? readError ?? undefined}
        rows={14}
        mono
        wrap="off"
        spellcheck={false}
        autoComplete="off"
      />
      <FileDrop
        accept={CONVERT_ACCEPT}
        onFiles={(files) => files[0] && void openFile(files[0])}
        onReject={(files) => files[0] && void openFile(files[0])}
      >
        or drop a .json, .yaml or .toml file here
      </FileDrop>
      <SelectField
        label="From"
        value={from}
        options={FROM_OPTIONS}
        onChange={onFrom}
        hint={from === 'auto' && out.detected ? `Detected: ${LABELS[out.detected]}` : undefined}
      />
    </>
  );

  return (
    <ToolColumns settings={settings} settingsLabel="Source">
      <SelectField label="To" value={to} options={TO_OPTIONS} onChange={onTo} />
      <TextAreaField
        label={`${LABELS[to]} output`}
        value={out.text}
        onInput={() => undefined}
        error={out.outputError}
        readOnly
        rows={14}
        mono
        wrap="off"
        spellcheck={false}
      />
      {out.notes.length > 0 && (
        <ul class="query-convert-notes" aria-label="Notes">
          {out.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      <div class="ui-actions">
        <Button variant="primary" onClick={() => void copy()}>
          Copy
        </Button>
        <Button onClick={download}>Download</Button>
      </div>
    </ToolColumns>
  );
}
