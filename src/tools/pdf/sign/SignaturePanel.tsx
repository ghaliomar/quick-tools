import { useEffect, useRef, useState } from 'preact/hooks';
import { Button, CheckboxField, SelectField, TabPanel, TabRow, TextField } from '../../../ui';
import { inks, signatureFonts, type Ink, type SignStyle } from './settings';
import {
  drawnSignature,
  imageSignature,
  loadImage,
  typedSignature,
  type Signature,
} from './signature';
import { addPoint, drawStrokes, padFit, pressureOf, strokeWidth, type Stroke } from './strokes';

// The signature: drawn with a mouse, pen or finger, typed in a bundled handwriting font, or an
// uploaded image. Its preview can be dragged onto a page, or tapped to place it on the chosen
// page.

export type SignatureTab = 'draw' | 'type' | 'image';

/** The latest signature, and the build in progress that placing waits for. */
export interface SignatureRef {
  current: Signature | null;
  pending: Promise<void>;
}

export interface SignaturePanelProps {
  style: SignStyle;
  onStyle: (style: SignStyle) => void;
  signature: SignatureRef;
  /** The preview was tapped, or the place button pressed. */
  onPlace: () => void;
  /** The preview was dropped at a point on the screen. */
  onDrop: (clientX: number, clientY: number) => void;
  /** Size of the preview while it is dragged, in CSS pixels. */
  dragWidth: () => number;
  canPlace: boolean;
  toast: (text: string) => void;
}

const PANEL = 'sign-signature-panel';
const dpr = () => Math.min(window.devicePixelRatio || 1, 2);

export function SignaturePanel({
  style,
  onStyle,
  signature,
  onPlace,
  onDrop,
  dragWidth,
  canPlace,
  toast,
}: SignaturePanelProps) {
  const [tab, setTab] = useState<SignatureTab>('draw');
  const [name, setName] = useState('');
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [knockOut, setKnockOut] = useState(true);
  const [preview, setPreview] = useState<Signature | null>(null);
  const [strokeCount, setStrokeCount] = useState(0);
  const pad = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const ref = useRef({ w: 0, h: 0 });
  const drawing = useRef<Stroke | null>(null);
  const seq = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);

  const padSize = () => {
    const c = pad.current;
    return { w: c?.clientWidth || 260, h: c?.clientHeight || 130 };
  };
  const fit = () => {
    const { w, h } = padSize();
    if (!strokes.current.length || !ref.current.w) ref.current = { w, h };
    return padFit(w, h, ref.current.w, ref.current.h);
  };
  const redraw = () => {
    const c = pad.current;
    if (!c) return;
    const { w, h } = padSize();
    const k = dpr();
    if (c.width !== Math.round(w * k) || c.height !== Math.round(h * k)) {
      c.width = Math.round(w * k);
      c.height = Math.round(h * k);
    }
    const g = c.getContext('2d');
    if (g) drawStrokes(g, strokes.current, fit() * k, style.ink);
  };

  // Builds the signature again after every change. Placing waits for the latest build, so a
  // stroke or a key just pressed is always included.
  const rebuild = () => {
    const mine = ++seq.current;
    const build = async () => {
      let sig: Signature | null = null;
      try {
        if (tab === 'draw')
          sig = await drawnSignature(
            strokes.current,
            ref.current.w || padSize().w,
            ref.current.h || padSize().h,
            style.ink,
          );
        else if (tab === 'type') sig = await typedSignature(name, style.font, style.ink);
        else if (image) sig = await imageSignature(image, knockOut);
      } catch {
        if (mine === seq.current && tab === 'image') {
          setImage(null);
          toast('That image cannot be used as a signature here. Try a PNG or JPEG.');
        }
        sig = null;
      }
      if (mine !== seq.current) {
        if (sig) URL.revokeObjectURL(sig.url);
        return;
      }
      signature.current = sig;
      setPreview(sig);
    };
    signature.pending = build();
  };

  useEffect(rebuild, [tab, name, image, knockOut, style.font, style.ink, strokeCount]);
  useEffect(() => {
    if (tab !== 'draw') return;
    redraw();
    const onResize = () => redraw();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [tab, style.ink]);

  const onPadDown = (e: PointerEvent) => {
    const c = pad.current;
    if (!c) return;
    e.preventDefault();
    // The pad may have been laid out while its panel was hidden.
    redraw();
    c.setPointerCapture(e.pointerId);
    const r = c.getBoundingClientRect();
    const f = fit();
    const stroke: Stroke = {
      width: strokeWidth(e.pointerType, f),
      points: [
        {
          x: (e.clientX - r.left) / f,
          y: (e.clientY - r.top) / f,
          p: pressureOf(e.pointerType, e.pressure),
        },
      ],
    };
    drawing.current = stroke;
    strokes.current.push(stroke);
    redraw();
  };
  const onPadMove = (e: PointerEvent) => {
    const stroke = drawing.current;
    const c = pad.current;
    if (!stroke || !c) return;
    const r = c.getBoundingClientRect();
    const f = fit();
    const events = e.getCoalescedEvents?.() ?? [];
    for (const ev of events.length ? events : [e])
      addPoint(
        stroke,
        {
          x: (ev.clientX - r.left) / f,
          y: (ev.clientY - r.top) / f,
          p: pressureOf(ev.pointerType, ev.pressure),
        },
        f,
      );
    redraw();
  };
  const onPadUp = () => {
    if (!drawing.current) return;
    drawing.current = null;
    setStrokeCount(strokes.current.length);
    // A new count can equal the old one after undo, so build in any case.
    rebuild();
  };

  // The preview: a tap places the signature on the chosen page; a drag drops it on a page.
  const onPreviewDown = (e: PointerEvent) => {
    if (!signature.current) return;
    e.preventDefault();
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const sx = e.clientX;
    const sy = e.clientY;
    let moved = false;
    let ghost: HTMLDivElement | null = null;
    const sig = signature.current;
    const gw = dragWidth();
    const gh = (gw * sig.h) / sig.w;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
      moved = true;
      if (!ghost) {
        ghost = document.createElement('div');
        ghost.className = 'sign-ghost';
        const img = new Image();
        img.src = sig.url;
        img.alt = '';
        ghost.append(img);
        ghost.style.width = `${gw}px`;
        ghost.style.height = `${gh}px`;
        document.body.append(ghost);
      }
      ghost.style.left = `${ev.clientX - gw / 2}px`;
      ghost.style.top = `${ev.clientY - gh / 2}px`;
    };
    const up = (ev: PointerEvent) => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      ghost?.remove();
      if (!moved) onPlace();
      else if (ev.type !== 'pointercancel') onDrop(ev.clientX, ev.clientY);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  const fontOptions = signatureFonts.map((f) => ({ value: f.id, label: f.label }));
  const inkOptions = inks.map((i) => ({ value: i.value, label: i.label }));

  return (
    <section class="sign-section" aria-labelledby="sign-signature-heading" id="sign-signature">
      <h2 class="sign-heading" id="sign-signature-heading" tabIndex={-1}>
        Signature
      </h2>
      <TabRow
        label="How to make the signature"
        panelId={PANEL}
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'draw', label: 'Draw' },
          { value: 'type', label: 'Type' },
          { value: 'image', label: 'Image' },
        ]}
      />
      <TabPanel id={PANEL} value={tab}>
        {tab === 'draw' && (
          <div class="sign-tab">
            <canvas
              ref={pad}
              id="sign-pad"
              class="sign-pad"
              role="img"
              aria-label="Signature pad: draw with a mouse, pen or finger"
              onPointerDown={onPadDown}
              onPointerMove={onPadMove}
              onPointerUp={onPadUp}
              onPointerCancel={onPadUp}
            />
            <div class="sign-row">
              <Button
                id="sign-undo"
                disabled={!strokeCount}
                onClick={() => {
                  strokes.current.pop();
                  setStrokeCount(strokes.current.length);
                  redraw();
                  rebuild();
                }}
              >
                Undo stroke
              </Button>
              <Button
                id="sign-clear"
                disabled={!strokeCount}
                onClick={() => {
                  strokes.current = [];
                  setStrokeCount(0);
                  redraw();
                  rebuild();
                }}
              >
                Clear
              </Button>
            </div>
          </div>
        )}
        {tab === 'type' && (
          <div class="sign-tab">
            <TextField
              id="sign-name"
              label="Name to sign"
              value={name}
              autoComplete="name"
              onInput={setName}
            />
            <SelectField
              id="sign-font"
              label="Style"
              value={style.font}
              options={fontOptions}
              onChange={(font) => onStyle({ ...style, font })}
            />
          </div>
        )}
        {tab === 'image' && (
          <div class="sign-tab">
            <Button id="sign-pick" onClick={() => fileInput.current?.click()}>
              Choose an image
            </Button>
            <input
              ref={fileInput}
              id="sign-file"
              class="ui-visually-hidden"
              type="file"
              tabIndex={-1}
              aria-hidden="true"
              accept="image/png,image/jpeg,.png,.jpg,.jpeg,image/*"
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                if (!file) return;
                loadImage(file).then(setImage, () => toast('That image could not be read.'));
              }}
            />
            <CheckboxField
              id="sign-knockout"
              label="Make a white background transparent"
              checked={knockOut}
              onChange={setKnockOut}
            />
          </div>
        )}
        {tab !== 'image' && (
          <SelectField
            id="sign-ink"
            label="Ink"
            value={style.ink}
            options={inkOptions}
            onChange={(ink) => onStyle({ ...style, ink: ink as Ink })}
          />
        )}
      </TabPanel>
      <div
        class={preview ? 'sign-preview' : 'sign-preview sign-preview-empty'}
        id="sign-preview"
        title={preview ? 'Drag onto a page, or tap to place it on the chosen page' : undefined}
        aria-hidden="true"
        onPointerDown={onPreviewDown}
      >
        {preview ? (
          <img src={preview.url} alt="" draggable={false} />
        ) : tab === 'draw' ? (
          'Draw above'
        ) : tab === 'type' ? (
          'Type a name above'
        ) : (
          'Choose an image above'
        )}
      </div>
      <Button id="sign-place" variant="primary" disabled={!canPlace} onClick={onPlace}>
        Place signature on the page
      </Button>
      <p class="ui-hint sign-disclaimer" id="sign-disclaimer">
        This adds a picture of a signature. It is not a cryptographic digital signature.
      </p>
    </section>
  );
}
