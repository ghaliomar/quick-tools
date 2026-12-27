import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { downloadBytes } from '../../../shared/download';
import { looksLikePdf, readBytes } from '../../../shared/files';
import { saveState, storageKey } from '../../../shared/storage';
import {
  Button,
  buttonClass,
  CheckboxField,
  ColorField,
  FileDrop,
  NumberField,
  PageShell,
  TextField,
  Toast,
  ToolColumns,
  useToast,
} from '../../../ui';
import { lazy, needsReload, RELOAD_MESSAGE } from '../lazy';
import pdfLibLicense from '../LICENSE-pdf-lib.txt?url';
import pdfjsLicense from '../LICENSE-pdfjs.txt?url';
import type { DisplayDocs } from '../render/pdfjs';
import type { FormWriterClient } from '../writer/client';
import { WriterStopped } from '../writer/errors';
import { PageCanvases } from './canvases';
import {
  boxRoom,
  changedValues,
  describeValue,
  formNote,
  listedFields,
  pageWidgets,
  sameValue,
  shownWidgets,
  typeName,
} from './fields';
import { FieldInput } from './FieldInput';
import fontLicense from './LICENSE-fonts.txt?url';
import { pageTransform, type ViewRect, type ViewTransform } from './geometry';
import { hexRgb, measureText, textPng, type Placed } from './placed';
import { PlacedBox } from './PlacedBox';
import {
  avoidStacking,
  clampToPage,
  describePosition,
  keyAction,
  moveToPage,
  round1,
  scaleAround,
  signatureSize,
  SMALL_TEXT,
  type PageSize,
} from './placement';
import type { SignStyle } from './settings';
import { SignaturePanel, type SignatureRef } from './SignaturePanel';
import { isWinAnsi, normalizeText, TEXT_HEIGHT, todayText } from './text';
import type { FieldInfo, FieldValue, FormInfo, Placement } from './types';
import './sign.css';

// PDF Toolkit, Fill & sign: one PDF at a time, saved whole (form, links and every page kept).
// Form fields are live inputs on the rendered pages; signatures and text are placed by dragging
// and saved into the page content.

const STYLE_KEY = storageKey('pdf', 'sign');
const MIN_FIT = 0.6;
const MAX_FIT = 1.6;
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 4;
const MAX_PIXELS = 12e6;
const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3];

/** pdf.js, loaded with the first PDF. */
const loadPdfjs = lazy(() => import('../render/pdfjs'));
/** The writer and its library, loaded with the first PDF. */
const loadWriter = lazy(() => import('../writer/client'));

interface PageView {
  index: number;
  rotate: number;
  t: ViewTransform;
}

interface OpenDoc {
  id: number;
  name: string;
  info: FormInfo;
  pages: PageView[];
}

interface Notice {
  id: number;
  text: string;
}

const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
const placementsKey = (items: readonly Placed[]) =>
  JSON.stringify(
    items.map((p) => [
      p.id,
      p.page,
      round1(p.x),
      round1(p.y),
      round1(p.w),
      round1(p.h),
      p.text ?? '',
      p.size ?? 0,
      p.color ?? '',
    ]),
  );
const fileName = (typed: string, fallback: string) =>
  `${(typed.trim() || fallback || 'document').replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]+/g, '-')}.pdf`;

export function SignPage({ initial }: { initial: SignStyle }) {
  const toast = useToast();
  const [style, setStyle] = useState(initial);
  const [doc, setDocState] = useState<OpenDoc | null>(null);
  const [values, setValuesState] = useState<Record<string, FieldValue>>({});
  const [items, setItemsState] = useState<readonly Placed[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const [avail, setAvail] = useState(600);
  const [pick, setPick] = useState(0);
  const [flatten, setFlatten] = useState(false);
  const [outName, setOutName] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [notices, setNotices] = useState<readonly Notice[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const [text, setText] = useState('');
  const [textSize, setTextSize] = useState(11);
  const [textColor, setTextColor] = useState('#111111');
  const [drawn, setDrawn] = useState(0);
  const [stuck, setStuck] = useState(false);

  const docRef = useRef<OpenDoc | null>(null);
  const valuesRef = useRef(values);
  const itemsRef = useRef(items);
  const savedRef = useRef({ values: {} as Record<string, FieldValue>, items: '[]' });
  const busyRef = useRef(false);
  const nextId = useRef(1);
  const seq = useRef(0);
  const writerRef = useRef<FormWriterClient | null>(null);
  const display = useRef<DisplayDocs | null>(null);
  const viewer = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const noticesRef = useRef<HTMLUListElement>(null);
  const signature = useRef<SignatureRef>({ current: null, pending: Promise.resolve() }).current;
  const shownWarnings = useRef(new Set<string>());
  const warnedSmall = useRef(new Set<number>());
  const focusAfter = useRef<number | null>(null);
  const keepPlace = useRef<{ page: number; frac: number; top: number } | null>(null);
  const pickedAt = useRef(0);
  const lastPage = useRef(0);
  const announceTimers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const canvases = useMemo(
    () =>
      new PageCanvases(
        async (index, scale) => {
          const d = docRef.current;
          const docs = display.current;
          if (!d || !docs) return null;
          const { drawPage } = await loadPdfjs();
          return docs.with(d.id, (pdf) => drawPage(pdf, index, scale, MAX_PIXELS));
        },
        () => setDrawn((n) => n + 1),
      ),
    [],
  );

  const setDoc = (d: OpenDoc | null) => {
    docRef.current = d;
    setDocState(d);
  };
  const setValues = (v: Record<string, FieldValue>) => {
    valuesRef.current = v;
    setValuesState(v);
  };
  const setItems = (list: readonly Placed[]) => {
    itemsRef.current = list;
    setItemsState(list);
  };

  useEffect(() => {
    saveState(STYLE_KEY, style);
  }, [style]);

  // ----- messages -----

  const notice = (text: string) => {
    setNotices((list) =>
      // The same message twice says nothing new.
      list.some((x) => x.text === text) ? list : [...list, { id: nextId.current++, text }],
    );
    if ((noticesRef.current?.getBoundingClientRect().top ?? 0) < 0) toast.show(text, 6000);
  };
  const clearReload = () =>
    setNotices((list) =>
      list.some((x) => x.text === RELOAD_MESSAGE)
        ? list.filter((x) => x.text !== RELOAD_MESSAGE)
        : list,
    );
  const announce = (message: string) => {
    for (const t of announceTimers.current) clearTimeout(t);
    setAnnouncement('');
    announceTimers.current = [
      setTimeout(() => setAnnouncement(message), 30),
      setTimeout(() => setAnnouncement(''), 5000),
    ];
  };
  const failure = (e: unknown, prefix: string) => {
    if (needsReload(e)) notice(RELOAD_MESSAGE);
    else if (e instanceof WriterStopped) notice(e.message);
    else notice(`${prefix}${e instanceof Error ? e.message : String(e)}`);
  };

  const writer = async () => {
    // A writer whose worker never started holds nothing yet: a new one replaces it.
    if (writerRef.current?.failedToStart()) writerRef.current = null;
    const { startFormWriter } = await loadWriter();
    clearReload();
    return (writerRef.current ??= startFormWriter());
  };
  const displayDocs = async () => {
    const { DisplayDocs } = await loadPdfjs();
    clearReload();
    return (display.current ??= new DisplayDocs());
  };

  // ----- state of the document -----

  const dirty = () => {
    if (!docRef.current) return false;
    if (placementsKey(itemsRef.current) !== savedRef.current.items) return true;
    return docRef.current.info.fields.some(
      (f) => !sameValue(valuesRef.current[f.name], savedRef.current.values[f.name]),
    );
  };
  const snapshot = (v: Record<string, FieldValue>, key: string) => {
    savedRef.current = { values: v, items: key };
  };

  const pageSize = (index: number): PageSize => {
    const t = docRef.current?.pages[index]?.t;
    return { width: t?.width ?? 612, height: t?.height ?? 792 };
  };
  const scaleFor = (p: PageView) => zoom ?? Math.max(MIN_FIT, Math.min(avail / p.t.width, MAX_FIT));

  // ----- opening a PDF -----

  const closeDoc = () => {
    const d = docRef.current;
    for (const p of itemsRef.current) if (p.url) URL.revokeObjectURL(p.url);
    setItems([]);
    setSelected(null);
    canvases.clear();
    if (d) {
      writerRef.current?.close(d.id);
      display.current?.remove(d.id);
    }
    setDoc(null);
    setNotices([]);
    shownWarnings.current = new Set();
  };

  const openFile = async (file: File | undefined, note?: string) => {
    if (!file || busyRef.current) return;
    const current = docRef.current;
    if (
      current &&
      dirty() &&
      !confirm(`Open ${file.name}? The changes to ${current.name} have not been saved.`)
    )
      return;
    busyRef.current = true;
    setBusy(true);
    setStatus(`Opening ${file.name}…`);
    try {
      const bytes = await readBytes(file);
      if (!looksLikePdf(bytes)) {
        notice(`${file.name}: this is not a PDF.`);
        return;
      }
      const w = await writer();
      const id = nextId.current++;
      const opened = await w.openForm(id, bytes);
      if (!opened.ok) {
        if (opened.reason === 'encrypted') {
          const { needsPassword } = await loadPdfjs();
          notice(
            `${file.name}: ` +
              ((await needsPassword(bytes))
                ? 'this PDF needs a password to open, and password-protected files cannot be edited here.'
                : 'this PDF is encrypted to restrict editing, so it cannot be filled in or signed here.'),
          );
        } else
          notice(`${file.name}: this PDF looks damaged and could not be read (${opened.message}).`);
        return;
      }
      const docs = await displayDocs();
      let numPages: number;
      try {
        numPages = await docs.add(id, bytes);
      } catch (e) {
        w.close(id);
        if (needsReload(e)) throw e;
        notice(
          `${file.name}: could not be displayed (${e instanceof Error ? e.message : String(e)}).`,
        );
        return;
      }
      // The pages shown come from pdf.js and the saved file from the writer. If they disagree
      // about the pages (a damaged page tree), what is shown would not be what is saved.
      if (numPages !== opened.pageCount) {
        docs.remove(id);
        w.close(id);
        notice(
          `${file.name}: the page structure of this PDF is damaged, so it cannot be edited safely here.`,
        );
        return;
      }
      closeDoc();
      const info = opened.form;
      const pages = info.pages.map((g, index) => ({
        index,
        rotate: g.rotate,
        t: pageTransform(g),
      }));
      const initialValues: Record<string, FieldValue> = {};
      for (const f of info.fields) initialValues[f.name] = structuredClone(f.value);
      seq.current++;
      lastPage.current = 0;
      setPick(0);
      setFlatten(false);
      setOutName('');
      setValues(initialValues);
      snapshot(initialValues, '[]');
      setDoc({ id, name: file.name, info, pages });
      if (note) notice(note);
      for (const warning of info.warnings) {
        shownWarnings.current.add(warning);
        notice(warning);
      }
    } catch (e) {
      failure(e, `${file.name}: could not be opened (`);
    } finally {
      busyRef.current = false;
      setBusy(false);
      setStatus('');
    }
  };

  // ----- fields -----

  const setField = (name: string, value: FieldValue) =>
    setValues({ ...valuesRef.current, [name]: value });

  const focusField = (f: FieldInfo) => {
    const el = document.querySelector<HTMLElement>(`[data-field="${CSS.escape(f.name)}"]`);
    const sig = !el && f.type === 'signature';
    const w = shownWidgets(f)[0];
    if (!el || sig) {
      if (w)
        document
          .querySelector(`.sign-page[data-page="${w.page}"]`)
          ?.scrollIntoView({ block: 'center' });
      if (sig && w)
        requestAnimationFrame(() =>
          document
            .querySelector<HTMLElement>(`.sign-page[data-page="${w.page}"] .sign-sigfield button`)
            ?.focus({ preventScroll: true }),
        );
      return;
    }
    (el.closest('.sign-box') ?? el).scrollIntoView({ block: 'center' });
    el.focus({ preventScroll: true });
  };

  // ----- pages, zoom and the page picker -----

  useEffect(() => {
    const el = viewer.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setAvail(Math.max(200, el.clientWidth - 2)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /** The page most in view; with none in view, the last one that was. */
  const currentPage = () => {
    const d = docRef.current;
    if (!d) return 0;
    const top = toolbarBottom();
    let best = -1;
    let bestArea = 0;
    for (const el of document.querySelectorAll<HTMLElement>('.sign-page')) {
      const r = el.getBoundingClientRect();
      const vis = Math.max(0, Math.min(r.bottom, window.innerHeight) - Math.max(r.top, top));
      if (vis > bestArea) {
        bestArea = vis;
        best = Number(el.dataset.page);
      }
    }
    if (best >= 0) lastPage.current = best;
    return Math.min(lastPage.current, d.pages.length - 1);
  };
  const toolbarBottom = () => {
    const tb = toolbar.current;
    if (!tb) return 0;
    const r = tb.getBoundingClientRect();
    return r.top <= 1 ? r.bottom : 0;
  };
  const targetPage = () => (docRef.current?.pages[pick] ? pick : currentPage());

  const changeZoom = (z: number | null) => {
    const d = docRef.current;
    if (!d) return;
    const index = currentPage();
    const el = document.querySelector<HTMLElement>(`.sign-page[data-page="${index}"]`);
    if (el) {
      const r = el.getBoundingClientRect();
      keepPlace.current = {
        page: index,
        frac: r.height ? Math.max(0, -r.top) / r.height : 0,
        top: r.top > 0 ? r.top : 0,
      };
    }
    const next = z === null ? null : Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
    setZoom(next);
    const page = d.pages[index];
    const shown = page
      ? Math.round((next ?? Math.max(MIN_FIT, Math.min(avail / page.t.width, MAX_FIT))) * 100)
      : 100;
    announce(`Zoom ${shown}%`);
  };
  useLayoutEffect(() => {
    const keep = keepPlace.current;
    keepPlace.current = null;
    if (!keep) return;
    const el = document.querySelector<HTMLElement>(`.sign-page[data-page="${keep.page}"]`);
    if (!el) return;
    const r = el.getBoundingClientRect();
    window.scrollTo(window.scrollX, r.top + window.scrollY + keep.frac * r.height - keep.top);
  }, [zoom]);

  // The tools beside the pages stick below the toolbar, and pages, fields and headings scroll
  // to just below it. Its height changes as it wraps; where it does not stick, it is 0.
  useEffect(() => {
    const tb = toolbar.current;
    if (!tb) return;
    const update = () => {
      const sticky = getComputedStyle(tb).position === 'sticky';
      tb.parentElement?.style.setProperty('--sign-toolbar', `${sticky ? tb.offsetHeight : 0}px`);
    };
    update();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    ro?.observe(tb);
    window.addEventListener('resize', update);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  // The picker follows the page in view; the toolbar gets a hairline when it is stuck.
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const tb = toolbar.current;
        setStuck(
          !!tb &&
            getComputedStyle(tb).position === 'sticky' &&
            tb.getBoundingClientRect().top <= 1 &&
            window.scrollY > 0,
        );
        if (!docRef.current || Date.now() - pickedAt.current < 800) return;
        if (document.activeElement?.id === 'sign-page-pick') return;
        setPick(currentPage());
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // ----- placing signatures and text -----

  const select = (id: number | null) => setSelected(id);

  /** True once for the item that should take focus when it is drawn (new or moved). */
  const takeFocus = (id: number) => {
    if (focusAfter.current !== id) return false;
    focusAfter.current = null;
    return true;
  };

  const checkSmall = (p: Placed) => {
    if (p.kind !== 'text' || p.size === undefined) return;
    if (p.size < SMALL_TEXT && !warnedSmall.current.has(p.id)) {
      warnedSmall.current.add(p.id);
      toast.show(`This text is now ${round1(p.size)} pt, which may be too small to read.`);
    } else if (p.size >= SMALL_TEXT) warnedSmall.current.delete(p.id);
  };

  const addItem = (p: Placed) => {
    const placed = avoidStacking(p, itemsRef.current, pageSize(p.page));
    setItems([...itemsRef.current, placed]);
    checkSmall(placed);
    select(placed.id);
    focusAfter.current = placed.id;
    return placed;
  };

  const updateItem = (p: Placed) => setItems(itemsRef.current.map((q) => (q.id === p.id ? p : q)));

  const removeItem = (p: Placed) => {
    const list = itemsRef.current;
    const at = list.findIndex((q) => q.id === p.id);
    const el = document.querySelector(`.sign-placed[data-id="${p.id}"]`);
    const hadFocus = !!el?.contains(document.activeElement);
    const rest = list.filter((q) => q.id !== p.id);
    if (p.url) URL.revokeObjectURL(p.url);
    setItems(rest);
    if (selected === p.id) select(null);
    toast.show(p.kind === 'text' ? 'Text removed' : 'Signature removed');
    if (hadFocus) {
      // Focus goes to the next item (or the one before); with none left, to the button that
      // adds another.
      const next = rest[Math.min(at, rest.length - 1)];
      if (next) {
        select(next.id);
        focusAfter.current = next.id;
      } else
        document
          .getElementById(p.kind === 'text' ? 'sign-add-text' : 'sign-add-signature')
          ?.focus({ preventScroll: true });
    }
  };

  /** Waits for the signature being built. */
  const signatureReady = async () => {
    let p: Promise<void>;
    do {
      p = signature.pending;
      await p;
    } while (p !== signature.pending);
    return signature.current;
  };
  const needSignature = () => {
    toast.show('Make a signature in the Signature panel first.');
    const head = document.getElementById('sign-signature-heading');
    head?.scrollIntoView({ block: 'center' });
    head?.focus({ preventScroll: true });
  };
  const newSignature = async (
    page: number,
    cx: number,
    cy: number,
    fit?: { w: number; h: number },
  ) => {
    const sig = await signatureReady();
    if (!sig || !docRef.current) {
      needSignature();
      return;
    }
    const { w, h } = signatureSize(sig.w / sig.h, pageSize(page), fit);
    const png = sig.png;
    addItem({
      id: nextId.current++,
      page,
      kind: 'image',
      png,
      url: URL.createObjectURL(new Blob([png as Uint8Array<ArrayBuffer>], { type: 'image/png' })),
      w,
      h,
      x: cx - w / 2,
      y: cy - h / 2,
    });
  };
  const placeSignature = () => {
    if (!docRef.current) return;
    const page = targetPage();
    const size = pageSize(page);
    void newSignature(page, size.width / 2, size.height * 0.75);
  };
  const signInto = (page: number, r: ViewRect) =>
    void newSignature(page, r.x + r.w / 2, r.y + r.h / 2, { w: r.w, h: r.h });
  const dropSignature = (clientX: number, clientY: number) => {
    const d = docRef.current;
    if (!d) return;
    for (const el of document.querySelectorAll<HTMLElement>('.sign-page')) {
      const r = el.getBoundingClientRect();
      if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) continue;
      const index = Number(el.dataset.page);
      const page = d.pages[index];
      if (!page) return;
      const s = scaleFor(page);
      void newSignature(index, (clientX - r.left) / s, (clientY - r.top) / s);
      return;
    }
  };

  const placeText = async () => {
    const d = docRef.current;
    if (!d) return;
    const value = normalizeText(text, false).trim();
    if (!value) {
      toast.show('Type the text to place in the Text panel first.');
      const input = document.getElementById('sign-text');
      input?.scrollIntoView({ block: 'center' });
      input?.focus({ preventScroll: true });
      return;
    }
    const size = Math.max(4, Math.min(72, textSize || 11));
    const page = targetPage();
    const ps = pageSize(page);
    const w = await measureText(value, size);
    const h = size * TEXT_HEIGHT;
    addItem({
      id: nextId.current++,
      page,
      kind: 'text',
      text: value,
      size,
      color: textColor,
      w,
      h,
      x: ps.width / 2 - w / 2,
      y: ps.height * 0.85 - h / 2,
    });
  };

  const onItemKey = (p: Placed, e: KeyboardEvent) => {
    const action = keyAction(e.key, e.shiftKey);
    if (!action || e.target !== e.currentTarget) return;
    e.preventDefault();
    const size = pageSize(p.page);
    if ('remove' in action) return removeItem(p);
    if ('deselect' in action) {
      // Focus goes to the item's page, so the keyboard stays where the item is.
      select(null);
      document
        .querySelector<HTMLElement>(`.sign-page[data-page="${p.page}"]`)
        ?.focus({ preventScroll: true });
      return;
    }
    if ('page' in action) {
      const to = p.page + action.page;
      if (!docRef.current?.pages[to]) {
        announce(to < 0 ? 'Already on the first page' : 'Already on the last page');
        return;
      }
      const moved = moveToPage(p, size, pageSize(to), to);
      updateItem(moved);
      focusAfter.current = moved.id;
      requestAnimationFrame(() =>
        document
          .querySelector(`.sign-placed[data-id="${moved.id}"]`)
          ?.scrollIntoView({ block: 'center' }),
      );
      announce(`Moved to page ${to + 1}`);
      return;
    }
    if ('scale' in action) {
      const next = scaleAround(p, action.scale, size);
      updateItem(next);
      checkSmall(next);
      announce(
        next.kind === 'text'
          ? `Text size ${round1(next.size ?? 0)} points`
          : `Width ${Math.round(next.w)} points`,
      );
      return;
    }
    const next = clampToPage({ ...p, x: p.x + action.move[0], y: p.y + action.move[1] }, size);
    updateItem(next);
    announce(describePosition(next, size));
  };

  // ----- saving -----

  const flattenable = !!doc?.info.fields.some((f) => f.type !== 'button' && !f.signed);
  const fallbackName = doc ? `${doc.name.replace(/\.pdf$/i, '')}-filled` : '';

  const save = async () => {
    const d = docRef.current;
    if (!d || busyRef.current) return;
    // Everything is read now: edits made while the file is built count as unsaved.
    const vals = valuesRef.current;
    const list = itemsRef.current;
    const key = placementsKey(list);
    const name = fileName(outName, fallbackName);
    const changed = changedValues(d.info.fields, vals);
    const doFlatten = flatten && flattenable;
    busyRef.current = true;
    setBusy(true);
    setStatus('Building the PDF…');
    try {
      const placements: Placement[] = [];
      for (const p of list) {
        const item: Placement = { page: p.page, x: p.x, y: p.y, w: p.w, h: p.h };
        if (p.kind === 'image') item.png = p.png;
        else {
          item.text = p.text;
          item.size = p.size;
          item.color = hexRgb(p.color ?? '#111111');
          // Used when no font in the writer has every character.
          if (!isWinAnsi(p.text ?? '')) item.png = await textPng(p);
        }
        placements.push(item);
      }
      const result = await (
        await writer()
      ).fill(d.id, { values: changed, flatten: doFlatten, placements });
      downloadBytes(result.bytes, name, 'application/pdf');
      if (docRef.current === d) {
        snapshot(vals, key);
        for (const w of result.warnings) {
          if (shownWarnings.current.has(w)) continue;
          shownWarnings.current.add(w);
          notice(w);
        }
      }
      toast.show(`Saved ${name}`);
    } catch (e) {
      failure(e, 'Could not build the PDF: ');
    } finally {
      busyRef.current = false;
      setBusy(false);
      setStatus('');
    }
  };

  // ----- drops and leaving the page -----

  const handlers = useRef({ openFile, dirty });
  handlers.current = { openFile, dirty };
  useEffect(() => {
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
    const onDragOver = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e) || e.defaultPrevented) return;
      e.preventDefault();
      const files = [...(e.dataTransfer?.files ?? [])];
      const pdfs = files.filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
      const pick = pdfs[0] ?? files[0];
      void handlers.current.openFile(
        pick,
        files.length > 1 && pick
          ? `Fill & sign works on one PDF at a time, so only ${pick.name} was opened.`
          : undefined,
      );
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (handlers.current.dirty()) e.preventDefault();
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, []);

  // ----- what the page shows -----

  const dynamic = doc?.info.xfa === 'dynamic';
  const listed = doc ? listedFields(doc.info.fields) : [];
  const pageCount = doc?.pages.length ?? 0;
  const current = doc?.pages[Math.min(pick, pageCount - 1)];
  const currentScale = current ? scaleFor(current) : 1;
  const zoomText = zoom === null ? 'Fit' : `${Math.round(currentScale * 100)}%`;
  const zoomValue = zoom === null ? 'fit' : String(Math.round(zoom * 100) / 100);
  const zoomOptions = [
    { value: 'fit', label: 'Fit' },
    ...ZOOMS.map((z) => ({ value: String(z), label: `${Math.round(z * 100)}%` })),
  ];
  if (!zoomOptions.some((o) => o.value === zoomValue))
    zoomOptions.push({ value: zoomValue, label: zoomText });
  const firstPageWidth = doc?.pages[0]
    ? Math.min(180, doc.pages[0].t.width * 0.4) * scaleFor(doc.pages[0])
    : 180;

  const toolbarEl = (
    <div
      ref={toolbar}
      class={stuck ? 'sign-toolbar sign-toolbar-stuck' : 'sign-toolbar'}
      role="toolbar"
      aria-label="Document"
    >
      <Button
        id="sign-open"
        variant="primary"
        onClick={() => fileInput.current?.click()}
        aria-label="Open a PDF"
      >
        <span>
          Open<span class="sign-long"> a PDF</span>
        </span>
      </Button>
      {doc && (
        <>
          <span class="sign-sep" />
          <span class="sign-zoom" role="group" aria-label="Zoom">
            <Button
              id="sign-zoom-out"
              aria-label="Zoom out"
              title="Zoom out"
              onClick={() => changeZoom(currentScale / 1.25)}
            >
              −
            </Button>
            <Button
              id="sign-zoom-fit"
              title="Fit pages to the width"
              aria-label={`Zoom ${Math.round(currentScale * 100)}%${zoom === null ? ', fitted to the width' : ''}. Fit to width`}
              onClick={() => changeZoom(null)}
            >
              {zoomText}
            </Button>
            <Button
              id="sign-zoom-in"
              aria-label="Zoom in"
              title="Zoom in"
              onClick={() => changeZoom(currentScale * 1.25)}
            >
              +
            </Button>
          </span>
          <span class="ui-select sign-zoom-menu">
            <select
              id="sign-zoom-menu"
              aria-label="Zoom"
              value={zoomValue}
              onChange={(e) =>
                changeZoom(e.currentTarget.value === 'fit' ? null : Number(e.currentTarget.value))
              }
            >
              {zoomOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </span>
          {!dynamic && (
            <>
              <label class="sign-page-pick">
                <span class="sign-long">Page</span>
                <span class="ui-select">
                  <select
                    id="sign-page-pick"
                    aria-label="Page to place signatures and text on (follows the page in view)"
                    value={String(Math.min(pick, pageCount - 1))}
                    onChange={(e) => {
                      const index = Number(e.currentTarget.value);
                      pickedAt.current = Date.now();
                      lastPage.current = index;
                      setPick(index);
                      document
                        .querySelector(`.sign-page[data-page="${index}"]`)
                        ?.scrollIntoView({ block: 'start' });
                    }}
                  >
                    {doc.pages.map((p) => (
                      <option key={p.index} value={String(p.index)}>
                        {p.index + 1} of {pageCount}
                      </option>
                    ))}
                  </select>
                </span>
              </label>
              <Button
                id="sign-add-signature"
                title="Place the signature on the chosen page"
                aria-label="Add signature"
                onClick={placeSignature}
              >
                <span>
                  <span class="sign-long">Add signature</span>
                  <span class="sign-short" aria-hidden="true">
                    Sign
                  </span>
                </span>
              </Button>
              <Button
                id="sign-add-text"
                title="Place the text from the Text panel on the chosen page"
                aria-label="Add text"
                onClick={() => void placeText()}
              >
                <span>
                  <span class="sign-long">Add text</span>
                  <span class="sign-short" aria-hidden="true">
                    Text
                  </span>
                </span>
              </Button>
            </>
          )}
        </>
      )}
      {doc && !dynamic && (
        <Button
          id="sign-download"
          aria-disabled={busy || undefined}
          title="Download the filled and signed PDF"
          onClick={() => void save()}
        >
          <span>
            Download<span class="sign-long"> PDF</span>
          </span>
        </Button>
      )}
      {!dynamic && (
        <a
          id="sign-to-tools"
          class={buttonClass('text')}
          href="#sign-signature"
          onClick={(e) => {
            e.preventDefault();
            const head = document.getElementById('sign-signature-heading');
            head?.scrollIntoView({ block: 'start' });
            head?.focus({ preventScroll: true });
          }}
        >
          <span class="sign-long">Signature and text</span>
          <span class="sign-short">Signature</span>
        </a>
      )}
      <span class="sign-count" id="sign-count">
        {status || (doc ? `${pageCount} ${pageCount === 1 ? 'page' : 'pages'}` : '')}
      </span>
    </div>
  );

  const fieldsSection = doc && (
    <section class="sign-section" aria-labelledby="sign-fields-heading">
      <h2 class="sign-heading" id="sign-fields-heading">
        Form fields
      </h2>
      <p class="sign-note" id="sign-form-note">
        {formNote(doc.info)}
      </p>
      {listed.length > 0 && (
        <ul class="sign-fields" aria-label="Form fields">
          {listed.map((f) => {
            const first = shownWidgets(f)[0];
            const value = describeValue(f, values[f.name] ?? null);
            const kindName = `${typeName(f)}${f.readOnly ? ', locked' : ''}`;
            const pageNumber = (first?.page ?? 0) + 1;
            return (
              <li key={f.name}>
                <button type="button" data-name={f.name} onClick={() => focusField(f)}>
                  <span
                    class={f.required ? 'sign-list-label sign-list-required' : 'sign-list-label'}
                  >
                    {f.label}
                    {f.required && (
                      <>
                        <span aria-hidden="true"> *</span>
                        <span class="ui-visually-hidden">, required</span>
                      </>
                    )}
                    <span class="ui-visually-hidden">,</span>
                  </span>
                  <span class="sign-list-value">
                    {value}
                    <span class="ui-visually-hidden">,</span>
                  </span>
                  <span class="sign-list-kind">
                    <span aria-hidden="true">
                      {kindName} · p. {pageNumber}
                    </span>
                    <span class="ui-visually-hidden">
                      {kindName}, page {pageNumber}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );

  const textSection = !dynamic && (
    <section class="sign-section" aria-labelledby="sign-text-heading">
      <h2 class="sign-heading" id="sign-text-heading">
        Text
      </h2>
      <TextField
        id="sign-text"
        label="Text to place"
        value={text}
        placeholder="Name, date, initials…"
        onInput={setText}
      />
      <Button
        id="sign-today"
        variant="text"
        onClick={() => {
          setText(todayText());
          document.getElementById('sign-text')?.focus();
        }}
      >
        Today’s date
      </Button>
      <div class="sign-row">
        <NumberField
          id="sign-text-size"
          label="Size"
          unit="pt"
          min={4}
          max={72}
          step={1}
          value={textSize}
          onChange={setTextSize}
        />
        <ColorField id="sign-text-color" label="Color" value={textColor} onChange={setTextColor} />
      </div>
      <Button
        id="sign-place-text"
        variant="primary"
        disabled={!doc}
        onClick={() => void placeText()}
      >
        Place text
      </Button>
      <p class="ui-hint" id="sign-keys">
        Drag placed items to move them; the corner handles resize them. A selected item also moves
        with the arrow keys (<kbd>Shift</kbd> for larger steps), resizes with <kbd>+</kbd> and{' '}
        <kbd>−</kbd>, changes page with <kbd>Page Up</kbd> and <kbd>Page Down</kbd>, and is removed
        with <kbd>Delete</kbd>.
      </p>
    </section>
  );

  const saveSection = doc && !dynamic && (
    <section class="sign-section" aria-labelledby="sign-save-heading">
      <h2 class="sign-heading" id="sign-save-heading">
        Save
      </h2>
      <TextField
        id="sign-name-out"
        label="File name"
        value={outName}
        placeholder={fallbackName}
        spellcheck={false}
        autoComplete="off"
        onInput={setOutName}
      />
      {flattenable && (
        <CheckboxField
          id="sign-flatten"
          label="Flatten the form"
          hint="Values become part of the page and can no longer be changed."
          checked={flatten}
          onChange={setFlatten}
        />
      )}
      <Button
        id="sign-save"
        variant="primary"
        aria-disabled={busy || undefined}
        onClick={() => void save()}
      >
        Download PDF
      </Button>
      <p class="ui-hint">
        The whole document is saved: every page, its links and, unless flattened, its form.
      </p>
    </section>
  );

  const settings = (
    <>
      {fieldsSection}
      {!dynamic && (
        <SignaturePanel
          style={style}
          onStyle={setStyle}
          signature={signature}
          canPlace={!!doc}
          onPlace={placeSignature}
          onDrop={dropSignature}
          dragWidth={() => firstPageWidth}
          toast={(m) => toast.show(m)}
        />
      )}
      {textSection}
      {saveSection}
    </>
  );

  return (
    <PageShell
      title="PDF Toolkit: Fill & sign"
      description={
        <>
          Fill in a PDF form, sign it, or add text. To merge, split or reorder pages, use{' '}
          <a href="../">Arrange pages</a>.
        </>
      }
    >
      <div class="sign-root" data-drawn={drawn}>
        {toolbarEl}
        <input
          ref={fileInput}
          id="sign-file-input"
          class="ui-visually-hidden"
          type="file"
          tabIndex={-1}
          aria-hidden="true"
          accept=".pdf,application/pdf"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            void openFile(file);
          }}
        />
        <ul class="sign-notices" ref={noticesRef}>
          {notices.map((item) => (
            <li key={item.id}>
              <span>{item.text}</span>
              <Button
                variant="text"
                aria-label="Dismiss"
                onClick={() => setNotices((list) => list.filter((x) => x.id !== item.id))}
              >
                ×
              </Button>
            </li>
          ))}
        </ul>
        <p class="ui-visually-hidden" aria-live="polite">
          {announcement}
        </p>
        <p class="ui-visually-hidden" id="sign-item-keys">
          Arrow keys move it, plus and minus resize it, Page Up and Page Down move it to another
          page, Delete removes it.
        </p>
        <ToolColumns
          outputFirst
          settings={settings}
          settingsLabel="Form, signature, text and saving"
        >
          <div class="sign-viewer" ref={viewer} id="sign-viewer">
            {!doc && (
              <div class="sign-empty">
                <FileDrop
                  accept={['.pdf', 'application/pdf']}
                  buttonLabel="Choose a PDF"
                  onFiles={(f) => void openFile(f[0])}
                  onReject={(f) => void openFile(f[0])}
                >
                  or drop a PDF here to fill in its form or sign it
                </FileDrop>
              </div>
            )}
            {doc &&
              doc.pages.map((p) => (
                <PageBox
                  key={`${doc.id}:${p.index}`}
                  page={p}
                  scale={scaleFor(p)}
                  canvases={canvases}
                  fields={doc.info.fields}
                  values={values}
                  items={items.filter((q) => q.page === p.index)}
                  selected={selected}
                  seq={seq.current}
                  topEdge={toolbarBottom}
                  onField={setField}
                  onSignHere={signInto}
                  onSelect={select}
                  onItemChange={(item, done) => {
                    updateItem(item);
                    if (done && item.kind === 'text') checkSmall(item);
                  }}
                  onItemKey={onItemKey}
                  onItemRemove={removeItem}
                  takeFocus={takeFocus}
                />
              ))}
          </div>
        </ToolColumns>
        <p class="sign-foot ui-hint">
          Everything stays in this browser: nothing is uploaded, and signatures and field values are
          never stored. Encrypted PDFs and dynamic XFA forms cannot be edited here. Pages drawn by
          pdf.js (<a href={pdfjsLicense}>Apache License 2.0</a>), files written with @cantoo/pdf-lib
          (<a href={pdfLibLicense}>MIT, with the notices of the libraries it uses</a>), and the
          fonts Noto Sans, Dancing Script, Great Vibes and Caveat (
          <a href={fontLicense}>SIL Open Font License 1.1</a>).
        </p>
      </div>
      <Toast state={toast} />
    </PageShell>
  );
}

interface PageBoxProps {
  page: PageView;
  scale: number;
  canvases: PageCanvases;
  fields: readonly FieldInfo[];
  values: Record<string, FieldValue>;
  items: readonly Placed[];
  selected: number | null;
  seq: number;
  topEdge: () => number;
  onField: (name: string, value: FieldValue) => void;
  onSignHere: (page: number, rect: ViewRect) => void;
  onSelect: (id: number | null) => void;
  onItemChange: (item: Placed, done: boolean) => void;
  onItemKey: (item: Placed, e: KeyboardEvent) => void;
  onItemRemove: (item: Placed) => void;
  takeFocus: (id: number) => boolean;
}

/** One page: its picture, its fields' inputs and the items placed on it. */
function PageBox({
  page,
  scale,
  canvases,
  fields,
  values,
  items,
  selected,
  seq,
  topEdge,
  onField,
  onSignHere,
  onSelect,
  onItemChange,
  onItemKey,
  onItemRemove,
  takeFocus,
}: PageBoxProps) {
  const slot = useRef<HTMLDivElement>(null);
  const widgets = useMemo(() => pageWidgets(fields, page.index, page.t.m), [fields, page]);
  const room = useMemo(() => boxRoom(widgets), [widgets]);
  const size = { width: page.t.width, height: page.t.height };

  useEffect(() => {
    if (slot.current) canvases.attach(page.index, slot.current, scale);
  }, [scale]);
  useEffect(() => () => canvases.detach(page.index), []);

  return (
    <div
      class="sign-page"
      data-page={page.index}
      tabIndex={-1}
      style={{
        width: `${Math.round(page.t.width * scale)}px`,
        height: `${Math.round(page.t.height * scale)}px`,
      }}
    >
      <span class="sign-page-number" aria-hidden="true">
        Page {page.index + 1}
      </span>
      <div class="sign-slot" ref={slot} />
      <div
        class="sign-layer"
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) onSelect(null);
        }}
      >
        {widgets.map((w) => (
          <FieldInput
            key={`${w.fieldIndex}:${w.widgetIndex}`}
            item={w}
            scale={scale}
            pageRotate={page.rotate}
            value={values[w.field.name] ?? null}
            room={room.get(w) ?? Infinity}
            seq={seq}
            coarse={coarse}
            onChange={onField}
            onSignHere={onSignHere}
          />
        ))}
        {items.map((item) => (
          <PlacedBox
            key={item.id}
            item={item}
            scale={scale}
            page={size}
            selected={selected === item.id}
            topEdge={topEdge}
            onSelect={onSelect}
            onChange={onItemChange}
            onKey={onItemKey}
            onRemove={onItemRemove}
            takeFocus={takeFocus}
            hintId="sign-item-keys"
          />
        ))}
      </div>
    </div>
  );
}
