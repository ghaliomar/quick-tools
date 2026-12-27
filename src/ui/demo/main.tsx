import { render, type ComponentChildren, type JSX } from 'preact';
import { useState } from 'preact/hooks';
import {
  Button,
  CheckboxField,
  ColorField,
  FileDrop,
  NumberField,
  PageShell,
  PreviewPanel,
  SelectField,
  TabPanel,
  TabRow,
  TextAreaField,
  TextField,
  Toast,
  ToolColumns,
  useToast,
  type ToastState,
} from '../index';
import { contrastRatio } from '../../shared/color';
import './demo.css';

type Content = 'link' | 'text' | 'wifi';
type Level = 'L' | 'M' | 'Q' | 'H';

const contentTabs = [
  { value: 'link', label: 'Link' },
  { value: 'text', label: 'Text' },
  { value: 'wifi', label: 'Wi-Fi' },
] as const;

const levels = [
  { value: 'L', label: 'Low (7%)' },
  { value: 'M', label: 'Medium (15%)' },
  { value: 'Q', label: 'Quartile (25%)' },
  { value: 'H', label: 'High (30%)' },
] as const;

const defaults = {
  content: 'link' as Content,
  link: 'https://ghaliomar.com/',
  text: '',
  network: '',
  level: 'M' as Level,
  size: 1024,
  foreground: '#1c2220',
  background: '#ffffff',
  quietZone: true,
};

/** A grid of squares that changes with the input, standing in for a real preview. */
function SamplePattern({
  seed,
  fg,
  bg,
  margin,
}: {
  seed: string;
  fg: string;
  bg: string;
  margin: boolean;
}) {
  const n = 21;
  const pad = margin ? 2 : 0;
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const corners = [
    [0, 0],
    [n - 7, 0],
    [0, n - 7],
  ];
  const cells: JSX.Element[] = [];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const corner = corners.find(
        ([cx = 0, cy = 0]) => x - cx >= 0 && x - cx < 7 && y - cy >= 0 && y - cy < 7,
      );
      const on = corner
        ? Math.max(Math.abs(x - (corner[0] ?? 0) - 3), Math.abs(y - (corner[1] ?? 0) - 3)) !== 2
        : ((x * 7 + y * 13 + hash) ^ (x * y)) % 3 === 0;
      if (on) cells.push(<rect key={`${x}-${y}`} x={x + pad} y={y + pad} width="1" height="1" />);
    }
  }
  const size = n + pad * 2;
  return (
    <svg
      class="demo-pattern"
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="Sample pattern"
      shape-rendering="crispEdges"
    >
      <rect width={size} height={size} fill={bg} />
      <g fill={fg}>{cells}</g>
    </svg>
  );
}

function Example({ toast }: { toast: ToastState }) {
  const [state, setState] = useState(defaults);
  const set = <K extends keyof typeof defaults>(key: K, value: (typeof defaults)[K]) =>
    setState((current) => ({ ...current, [key]: value }));
  const seed =
    state.content === 'link' ? state.link : state.content === 'text' ? state.text : state.network;

  const settings = (
    <>
      <TabRow
        label="Content"
        tabs={contentTabs}
        value={state.content}
        onChange={(value) => set('content', value)}
        panelId="demo-content"
      />
      <TabPanel id="demo-content" value={state.content}>
        {state.content === 'link' && (
          <TextField label="Link" type="url" value={state.link} onInput={(v) => set('link', v)} />
        )}
        {state.content === 'text' && (
          <TextAreaField label="Text" rows={3} value={state.text} onInput={(v) => set('text', v)} />
        )}
        {state.content === 'wifi' && (
          <TextField
            label="Network name"
            value={state.network}
            onInput={(v) => set('network', v)}
            autoComplete="off"
          />
        )}
      </TabPanel>
      <SelectField
        label="Error correction"
        value={state.level}
        options={levels}
        onChange={(value) => set('level', value)}
      />
      <NumberField
        label="Size"
        unit="px"
        min={64}
        max={4096}
        step={1}
        value={state.size}
        onChange={(value) => set('size', value)}
        hint="From 64 to 4096."
      />
      <div class="demo-pair">
        <ColorField
          label="Foreground"
          value={state.foreground}
          onChange={(value) => set('foreground', value)}
        />
        <ColorField
          label="Background"
          value={state.background}
          onChange={(value) => set('background', value)}
        />
      </div>
      <CheckboxField
        label="Quiet zone"
        checked={state.quietZone}
        onChange={(value) => set('quietZone', value)}
      />
    </>
  );

  return (
    <ToolColumns settings={settings}>
      <PreviewPanel caption={`21 × 21 modules · ${state.size} px`}>
        <SamplePattern
          seed={seed}
          fg={state.foreground}
          bg={state.background}
          margin={state.quietZone}
        />
      </PreviewPanel>
      <div class="ui-actions">
        <Button variant="primary" onClick={() => toast.show('Download PNG pressed')}>
          Download PNG
        </Button>
        <Button onClick={() => toast.show('Copy SVG pressed')}>Copy SVG</Button>
        <Button
          variant="text"
          onClick={() => {
            setState(defaults);
            toast.show('Settings reset');
          }}
        >
          Reset
        </Button>
      </div>
    </ToolColumns>
  );
}

function Section({ title, children }: { title: string; children: ComponentChildren }) {
  const id = `demo-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <section class="demo-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <div class="demo-grid">{children}</div>
    </section>
  );
}

function formatSize(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

function States({ toast }: { toast: ToastState }) {
  const [text, setText] = useState('');
  const [hex, setHex] = useState('');
  const [notes, setNotes] = useState('');
  const [format, setFormat] = useState<'csv' | 'tsv'>('csv');
  const [count, setCount] = useState(12);
  const [margin, setMargin] = useState<number | null>(null);
  const [copies, setCopies] = useState(1);
  const [link, setLink] = useState('ftp://example');
  const [label, setLabel] = useState('A label that runs long');
  const [agree, setAgree] = useState(false);
  const [color, setColor] = useState('#0a7655');
  const [paleColor, setPaleColor] = useState('#9ad1b8');
  const [checked, setChecked] = useState(true);
  const [unchecked, setUnchecked] = useState(false);
  const [tab, setTab] = useState<'one' | 'two' | 'three'>('one');
  const [files, setFiles] = useState<File[]>([]);
  const [rejected, setRejected] = useState<File[]>([]);

  return (
    <>
      <Section title="Text fields">
        <TextField label="Empty" placeholder="Placeholder" value={text} onInput={setText} />
        <TextField
          label="With hint"
          value="Some text"
          onInput={() => undefined}
          hint="Hint text under the field."
        />
        <TextField label="Monospace" mono value={hex} onInput={setHex} placeholder="0x00ff" />
        <TextField label="Disabled" value="Cannot edit" onInput={() => undefined} disabled />
        <TextField
          label="Read only"
          value="Can select, cannot edit"
          onInput={() => undefined}
          readOnly
        />
        <TextField
          label="With error"
          type="url"
          value={link}
          onInput={setLink}
          hint="Starts with https://"
          error={link.startsWith('https://') ? undefined : 'Not an https link.'}
        />
        <TextField
          label="With warning"
          value={label}
          onInput={setLabel}
          hint="Up to 20 characters fit on a label."
          warning={label.length > 20 ? 'Longer than 20 characters.' : undefined}
        />
        <TextAreaField label="Text area" value={notes} onInput={setNotes} rows={3} />
      </Section>

      <Section title="Select and number">
        <SelectField
          label="Format"
          value={format}
          options={[
            { value: 'csv', label: 'CSV' },
            { value: 'tsv', label: 'TSV' },
          ]}
          onChange={setFormat}
        />
        <SelectField
          label="Disabled select"
          value="a"
          options={[{ value: 'a', label: 'Only option' }]}
          onChange={() => undefined}
          disabled
        />
        <NumberField
          label="Count"
          min={1}
          max={100}
          value={count}
          onChange={setCount}
          hint="From 1 to 100. Arrow keys step by 1, Page Up and Page Down by 10."
        />
        <NumberField
          label="Margin"
          nullable
          unit="mm"
          min={0}
          max={50}
          placeholder="Auto"
          value={margin}
          onChange={setMargin}
          hint="Leave empty for automatic."
        />
        <SelectField
          label="Copies"
          value={copies}
          options={[1, 2, 4, 8].map((n) => ({ value: n, label: String(n) }))}
          onChange={setCopies}
        />
        <NumberField
          label="Disabled number"
          unit="mm"
          value={10}
          onChange={() => undefined}
          disabled
        />
      </Section>

      <Section title="Color and checkbox">
        <ColorField label="Color" value={color} onChange={setColor} />
        <ColorField label="Disabled color" value="#5b6561" onChange={() => undefined} disabled />
        <ColorField
          label="Color with warning"
          value={paleColor}
          onChange={setPaleColor}
          warning={contrastRatio(paleColor, '#ffffff') < 3 ? 'Low contrast on white.' : undefined}
        />
        <div>
          <CheckboxField label="Checked" checked={checked} onChange={setChecked} />
          <CheckboxField label="Not checked" checked={unchecked} onChange={setUnchecked} />
          <CheckboxField label="Disabled" checked={false} onChange={() => undefined} disabled />
        </div>
        <div>
          <CheckboxField
            label="With hint"
            hint="Hint text under the checkbox."
            checked={checked}
            onChange={setChecked}
          />
          <CheckboxField
            label="With error"
            checked={agree}
            onChange={setAgree}
            error={agree ? undefined : 'Must be checked.'}
          />
        </div>
      </Section>

      <Section title="Buttons">
        <div class="ui-actions">
          <Button variant="primary">Primary</Button>
          <Button>Secondary</Button>
          <Button variant="text">Text</Button>
        </div>
        <div class="ui-actions">
          <Button variant="primary" disabled>
            Primary
          </Button>
          <Button disabled>Secondary</Button>
          <Button variant="text" disabled>
            Text
          </Button>
        </div>
      </Section>

      <section class="demo-section" aria-labelledby="demo-tabs">
        <h2 id="demo-tabs">Tab row</h2>
        <TabRow
          label="Example tabs"
          tabs={[
            { value: 'one', label: 'First' },
            { value: 'two', label: 'Second' },
            { value: 'three', label: 'Disabled', disabled: true },
          ]}
          value={tab}
          onChange={setTab}
          panelId="demo-tab-panel"
        />
        <TabPanel id="demo-tab-panel" value={tab}>
          <p>{tab === 'one' ? 'First panel.' : 'Second panel.'}</p>
        </TabPanel>
      </section>

      <section class="demo-section" aria-labelledby="demo-output-first">
        <h2 id="demo-output-first">Columns with the output first</h2>
        <ToolColumns
          outputFirst
          settingsLabel="Sample settings"
          settings={<TextField label="Sample setting" value="" onInput={() => undefined} />}
        >
          <PreviewPanel label="Sample output">
            <span>The output comes first, on the left or above the settings.</span>
          </PreviewPanel>
        </ToolColumns>
      </section>

      <Section title="Preview panel">
        <PreviewPanel label="Empty preview">
          <span class="ui-muted">Nothing to show yet</span>
        </PreviewPanel>
        <PreviewPanel caption="210 × 297 mm · 1 page">
          <span>Preview content</span>
        </PreviewPanel>
      </Section>

      <Section title="File drop">
        <div>
          <FileDrop
            accept={['.txt', '.csv', 'text/*']}
            multiple
            onFiles={(chosen) => {
              setFiles(chosen);
              setRejected([]);
            }}
            onReject={setRejected}
          >
            or drop text files here
          </FileDrop>
          {(files.length > 0 || rejected.length > 0) && (
            <ul class="demo-files" aria-label="Files">
              {files.map((file, index) => (
                <li key={`${index}-${file.name}`}>
                  <span class="ui-mono">{file.name}</span>{' '}
                  <span class="ui-muted">{formatSize(file.size)}</span>
                </li>
              ))}
              {rejected.map((file, index) => (
                <li key={`rejected-${index}-${file.name}`}>
                  <span class="ui-mono">{file.name}</span>{' '}
                  <span class="ui-muted">not accepted</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <FileDrop onFiles={() => undefined} disabled>
          Disabled
        </FileDrop>
      </Section>

      <Section title="Toast">
        <div class="ui-actions">
          <Button onClick={() => toast.show('Copied')}>Show toast</Button>
          <Button
            onClick={() =>
              toast.show(
                'A longer message that wraps onto a second line when the window is narrow.',
              )
            }
          >
            Show long toast
          </Button>
        </div>
      </Section>
    </>
  );
}

function Demo() {
  const toast = useToast();
  return (
    <PageShell title="UI components" description="Shared components in each of their states.">
      <Example toast={toast} />
      <hr />
      <States toast={toast} />
      <Toast state={toast} />
    </PageShell>
  );
}

const root = document.getElementById('app');
if (root) render(<Demo />, root);
