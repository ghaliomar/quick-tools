import { useEffect, useId, useMemo, useRef, useState } from 'preact/hooks';
import { copyPng, copyText } from '../../shared/clipboard';
import { downloadBlob } from '../../shared/download';
import {
  drawingEps,
  drawingPdf,
  drawingPng,
  epsBlob,
  pdfBlob,
  svgBlob,
  svgMarkup,
} from '../../shared/export';
import { shareUrl } from '../../shared/hash';
import { saveState, storageKey } from '../../shared/storage';
import {
  Button,
  CheckboxField,
  ColorField,
  controlAria,
  FieldFrame,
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
} from '../../ui';
import { encodeQr, qrDrawing, textQr, utf8Length, type QrEcc } from './encode';
import meta from './meta';
import { baseName, buildPayload, type QrContent, type QrTab, type WifiSecurity } from './payload';
import {
  borderWarning,
  colorWarnings,
  defaultState,
  exportOptions,
  infoLine,
  MAX_BORDER,
  maxPrintSize,
  pngScale,
  pngSizes,
  printUnits,
  SHARE_KEY,
  toSaved,
  type PrintUnit,
  type QrState,
} from './settings';
import './qr.css';

const tabs: readonly { value: QrTab; label: string }[] = [
  { value: 'text', label: 'Text' },
  { value: 'wifi', label: 'Wi-Fi' },
  { value: 'contact', label: 'Contact' },
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone' },
  { value: 'sms', label: 'SMS' },
];

const eccOptions: readonly { value: QrEcc; label: string }[] = [
  { value: 'L', label: 'L, recovers about 7%' },
  { value: 'M', label: 'M, recovers about 15%' },
  { value: 'Q', label: 'Q, recovers about 25%' },
  { value: 'H', label: 'H, recovers about 30%' },
];

const securityOptions: readonly { value: WifiSecurity; label: string }[] = [
  { value: 'WPA', label: 'WPA / WPA2 / WPA3' },
  { value: 'WEP', label: 'WEP' },
  { value: 'nopass', label: 'None (open network)' },
];

const pxOptions = pngSizes.map((px) => ({ value: px, label: `${px} px` }));
const unitOptions = printUnits.map((unit) => ({ value: unit, label: unit }));

const STORE_KEY = storageKey('qr');
const PANEL_ID = 'qr-content';

/** A password input in the shared field frame, with a Show check box. */
function PasswordField(props: {
  value: string;
  onInput: (value: string) => void;
  disabled: boolean;
  hint: string;
  shown: boolean;
  onShownChange: (shown: boolean) => void;
}) {
  const id = 'wifipw';
  const { shown } = props;
  return (
    <FieldFrame id={id} label="Password" hint={props.hint}>
      <div class="qr-password">
        <input
          {...controlAria(id, props.hint, undefined)}
          id={id}
          class="ui-input"
          // Preact types each input type separately and cannot check a union of them.
          type={(shown ? 'text' : 'password') as 'text'}
          autoComplete="off"
          spellcheck={false}
          value={props.value}
          disabled={props.disabled}
          onInput={(event) => props.onInput(event.currentTarget.value)}
        />
        <CheckboxField label="Show" checked={shown} onChange={props.onShownChange} id="showpw" />
      </div>
    </FieldFrame>
  );
}

function ContentFields({
  tab,
  content,
  set,
  passwordShown,
  onPasswordShownChange,
}: {
  tab: QrTab;
  content: QrContent;
  set: <K extends keyof QrContent>(key: K, value: QrContent[K]) => void;
  passwordShown: boolean;
  onPasswordShownChange: (shown: boolean) => void;
}) {
  const text = (key: keyof QrContent) => ({
    id: key,
    value: content[key] as string,
    onInput: (value: string) => set(key, value),
    autoComplete: 'off',
  });
  switch (tab) {
    case 'text':
      return (
        <TextAreaField
          {...text('text')}
          label="Text or URL"
          placeholder="https://example.com"
          spellcheck={false}
          mono
          rows={5}
        />
      );
    case 'wifi':
      return (
        <>
          <TextField {...text('ssid')} label="Network name (SSID)" spellcheck={false} />
          <SelectField
            id="security"
            label="Security"
            value={content.security}
            options={securityOptions}
            onChange={(value) => set('security', value)}
          />
          <PasswordField
            shown={passwordShown}
            onShownChange={onPasswordShownChange}
            value={content.wifipw}
            onInput={(value) => set('wifipw', value)}
            disabled={content.security === 'nopass'}
            hint="Not saved and never put in a link."
          />
          <CheckboxField
            id="hidden"
            label="Hidden network"
            checked={content.hidden}
            onChange={(value) => set('hidden', value)}
          />
        </>
      );
    case 'contact':
      return (
        <>
          <div class="qr-pair">
            <TextField {...text('first')} label="First name" />
            <TextField {...text('last')} label="Last name" />
            <TextField {...text('cphone')} label="Phone" type="tel" />
            <TextField {...text('cemail')} label="Email" type="email" />
            <TextField {...text('org')} label="Organization" />
            <TextField {...text('jobtitle')} label="Job title" />
          </div>
          <TextField
            {...text('website')}
            label="Website"
            type="url"
            placeholder="https://"
            hint="Encoded as a vCard 3.0, which phones offer to save as a contact."
          />
        </>
      );
    case 'email':
      return (
        <>
          <TextField {...text('mailto')} label="To" type="email" />
          <TextField {...text('subject')} label="Subject" />
          <TextAreaField {...text('body')} label="Message" rows={4} />
        </>
      );
    case 'phone':
      return (
        <TextField
          {...text('tel')}
          label="Phone number"
          type="tel"
          placeholder="+1 555 123 4567"
          hint="Include the country code (such as +1) so the number works from anywhere."
        />
      );
    case 'sms':
      return (
        <>
          <TextField
            {...text('smsto')}
            label="Phone number"
            type="tel"
            placeholder="+1 555 123 4567"
          />
          <TextAreaField {...text('smsbody')} label="Message" rows={4} />
        </>
      );
  }
}

export function QrPage({ initial }: { initial: QrState }) {
  const toast = useToast();
  const [state, setState] = useState(initial);
  const [textShown, setTextShown] = useState(false);
  const [passwordShown, setPasswordShown] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);
  const textId = useId();

  const set = <K extends keyof QrState>(key: K, value: QrState[K]) =>
    setState((s) => ({ ...s, [key]: value }));
  const setContent = <K extends keyof QrContent>(key: K, value: QrContent[K]) =>
    setState((s) => ({ ...s, content: { ...s.content, [key]: value } }));

  // Saved after every change, but not on load, so opening a share link does
  // not replace the saved text until something is edited.
  const loaded = useRef(false);
  useEffect(() => {
    if (!loaded.current) {
      loaded.current = true;
      return;
    }
    saveState(STORE_KEY, toSaved(state));
  }, [state]);

  // On wide screens the first field of the content form starts focused.
  useEffect(() => {
    if (!window.matchMedia('(min-width: 761px)').matches) return;
    settingsRef.current?.querySelector<HTMLElement>('input, textarea')?.focus();
  }, []);

  const payload = buildPayload(state.tab, state.content);
  const result = useMemo(
    () => (payload ? encodeQr(payload, state.ecc) : null),
    [payload, state.ecc],
  );
  const symbol = result?.ok ? result.symbol : null;
  const bg = state.transparent ? null : state.bg;
  const drawing = useMemo(
    () => (symbol ? qrDrawing(symbol, state.border, state.fg, bg) : null),
    [symbol, state.border, state.fg, bg],
  );
  const files = drawing ? exportOptions(drawing, state) : null;
  const name = baseName(state.tab, state.content);
  const colors = symbol ? colorWarnings(state.fg, state.bg, state.transparent) : {};
  const quietZone = symbol ? borderWarning(state.border) : undefined;

  const pngFile = () => {
    if (!files) throw new Error('No code to save');
    return drawingPng(files.drawing, files.png);
  };

  const download = {
    png: async () => {
      try {
        downloadBlob(await pngFile(), name + '.png');
      } catch (e) {
        toast.show(e instanceof Error ? e.message : String(e));
      }
    },
    svg: () => {
      if (files) downloadBlob(svgBlob(svgMarkup(files.drawing, files.svg)), name + '.svg');
    },
    pdf: () => {
      if (files) downloadBlob(pdfBlob(drawingPdf(files.drawing, files.pdf)), name + '.pdf');
    },
    eps: () => {
      if (files) downloadBlob(epsBlob(drawingEps(files.drawing, files.eps)), name + '.eps');
    },
  };

  const copyImage = async () => {
    if (!files) return;
    const outcome = await copyPng(pngFile());
    toast.show(
      outcome === 'copied'
        ? 'Image copied'
        : outcome === 'unsupported'
          ? 'This browser cannot copy images'
          : 'Could not copy the image. The PNG download still works.',
    );
  };

  const copy = async (text: string, what: string) => {
    toast.show((await copyText(text)) ? `${what} copied` : 'Clipboard unavailable');
  };

  const shareLink = () => {
    const text = state.content.text;
    if (!text) {
      toast.show('Nothing to share');
      return;
    }
    void copy(shareUrl({ [SHARE_KEY]: text }, { rest: SHARE_KEY }), 'Share link');
  };

  const text = symbol && textShown ? textQr(symbol, state.border, state.textDark) : '';
  // Light text on dark for the dark background version; the code's own colors
  // otherwise, on white when the background is transparent.
  const ink = state.fg;
  const paper = state.transparent ? '#ffffff' : state.bg;
  const textStyle = state.textDark
    ? { color: paper, background: ink }
    : { color: ink, background: paper };

  const settings = (
    <div class="qr-settings" ref={settingsRef}>
      <TabRow
        label="Content type"
        tabs={tabs}
        value={state.tab}
        onChange={(value) => set('tab', value)}
        panelId={PANEL_ID}
      />
      <TabPanel id={PANEL_ID} value={state.tab}>
        <ContentFields
          tab={state.tab}
          content={state.content}
          set={setContent}
          passwordShown={passwordShown}
          onPasswordShownChange={setPasswordShown}
        />
        {state.tab !== 'text' && (
          <details class="qr-payload">
            <summary>Encoded text</summary>
            <pre>{payload || '(nothing yet)'}</pre>
          </details>
        )}
      </TabPanel>

      <h2 class="qr-heading">Options</h2>
      <SelectField
        id="ecc"
        label="Error correction"
        value={state.ecc}
        options={eccOptions}
        onChange={(value) => set('ecc', value)}
        hint="A higher level is used when it fits at the same size."
      />
      <NumberField
        id="border"
        label="Quiet zone"
        unit="modules"
        min={0}
        max={MAX_BORDER}
        step={1}
        value={state.border}
        onChange={(value) => set('border', value)}
        warning={quietZone}
      />
      <div class="qr-pair">
        <ColorField
          id="fg"
          label="Foreground"
          value={state.fg}
          onChange={(value) => set('fg', value)}
          warning={colors.fg}
        />
        <ColorField
          id="bg"
          label="Background"
          value={state.bg}
          onChange={(value) => set('bg', value)}
          disabled={state.transparent}
          warning={colors.bg}
        />
      </div>
      <div class="ui-actions">
        <Button
          variant="text"
          onClick={() => setState((s) => ({ ...s, fg: s.bg, bg: s.fg, transparent: false }))}
        >
          Swap colors
        </Button>
        <Button
          variant="text"
          onClick={() =>
            setState((s) => ({
              ...s,
              fg: defaultState.fg,
              bg: defaultState.bg,
              transparent: false,
            }))
          }
        >
          Black on white
        </Button>
        <CheckboxField
          id="transparent"
          label="Transparent background"
          checked={state.transparent}
          onChange={(value) => set('transparent', value)}
        />
      </div>
      <SelectField
        id="px"
        label="PNG size"
        value={state.px}
        options={pxOptions}
        onChange={(value) => set('px', value)}
        hint={
          drawing
            ? `The file is ${drawing.width * pngScale(drawing.width, state.px)} px, ` +
              `${pngScale(drawing.width, state.px)} px per module.`
            : 'Each module is a whole number of pixels.'
        }
      />
      <div class="qr-pair">
        <NumberField
          id="printsize"
          label="Print size"
          min={0.1}
          max={maxPrintSize(state.printUnit)}
          value={state.printSize}
          onChange={(value) => set('printSize', value)}
          hint={`Page width of the PDF and EPS, quiet zone included. At most ${maxPrintSize(state.printUnit)} ${state.printUnit}.`}
        />
        <SelectField<PrintUnit>
          id="printunit"
          label="Unit"
          value={state.printUnit}
          options={unitOptions}
          onChange={(value) =>
            setState((s) => ({
              ...s,
              printUnit: value,
              printSize: Math.min(s.printSize, maxPrintSize(value)),
            }))
          }
        />
      </div>
    </div>
  );

  let body;
  if (drawing) {
    const markup = svgMarkup(drawing, {
      crispEdges: 'svg',
      pathSeparator: ',',
      label: 'QR code',
    });
    body = <div class="qr-code" dangerouslySetInnerHTML={{ __html: markup }} />;
  } else if (result && !result.ok) {
    body = (
      <p class="qr-error">
        {result.tooLong
          ? `Too much text for a QR code at level ${state.ecc}. Shorten it, or pick a lower ` +
            'error correction level (L holds the most).'
          : `Could not encode this text (${result.message}).`}
      </p>
    );
  } else {
    body = <p class="ui-muted">The code shows up here.</p>;
  }

  return (
    <PageShell title={meta.name} description={meta.description}>
      <ToolColumns settings={settings} settingsLabel="Content and options">
        <PreviewPanel
          label="Preview"
          caption={symbol ? infoLine(symbol, state.ecc, utf8Length(payload)) : undefined}
        >
          <div class="qr-status" aria-live="polite">
            {body}
          </div>
        </PreviewPanel>
        <div class="ui-actions" role="group" aria-label="Save and copy">
          <Button variant="primary" disabled={!files} onClick={() => void download.png()}>
            Download PNG
          </Button>
          <Button disabled={!files} onClick={download.svg}>
            SVG
          </Button>
          <Button disabled={!files} onClick={download.pdf}>
            PDF
          </Button>
          <Button disabled={!files} onClick={download.eps}>
            EPS
          </Button>
          <Button disabled={!files} onClick={() => void copyImage()}>
            Copy image
          </Button>
          <Button
            disabled={!files}
            aria-expanded={textShown}
            aria-controls={textId}
            onClick={() => setTextShown((shown) => !shown)}
          >
            Text
          </Button>
        </div>
        {state.tab === 'text' && (
          <div class="ui-actions">
            <Button variant="text" onClick={shareLink}>
              Copy share link
            </Button>
          </div>
        )}
        <div id={textId} class="qr-textout" hidden={!textShown}>
          <div class="ui-actions">
            <Button disabled={!symbol} onClick={() => symbol && void copy(text, 'Text QR code')}>
              Copy text
            </Button>
            <CheckboxField
              id="textdark"
              label="For dark backgrounds"
              checked={state.textDark}
              onChange={(value) => set('textDark', value)}
            />
          </div>
          {text && (
            <pre class="qr-text" style={textStyle}>
              {text}
            </pre>
          )}
          <p class="ui-hint">
            Paste in a monospace font with no line spacing, such as a terminal or a code block.
          </p>
        </div>
        <p class="ui-hint">
          Settings are saved in this browser. Encoding by{' '}
          <a href="https://www.nayuki.io/page/qr-code-generator-library">
            Project Nayuki's QR Code generator library
          </a>{' '}
          (MIT).
        </p>
      </ToolColumns>
      <Toast state={toast} />
    </PageShell>
  );
}
