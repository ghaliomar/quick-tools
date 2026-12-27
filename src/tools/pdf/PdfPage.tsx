import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { downloadBytes } from '../../shared/download';
import { looksLikePdf, readBytes } from '../../shared/files';
import { saveState, storageKey } from '../../shared/storage';
import {
  Button,
  CheckboxField,
  FileDrop,
  NumberField,
  PageShell,
  SelectField,
  TextField,
  Toast,
  useToast,
} from '../../ui';
import { Grid, type CardAction, type TouchControl } from './Grid';
import type { ImagePageSize } from './images';
import meta from './meta';
import {
  chipCounts,
  countText,
  movePagesBefore,
  removePages,
  rotatePages,
  selectedIds,
  selectedPages,
  selectOnly,
  selectRange,
  setAllSelected,
  shiftPages,
  sourceColors,
  toggleSelected,
  type PageEntry,
  type Pages,
  type Source,
} from './model';
import { defaultName, groupName, outputBase, uniqueName } from './names';
import { splitGroups, type SplitMode } from './ranges';
import { readImage } from './render/image';
import { lazy, needsReload, RELOAD_MESSAGE } from './lazy';
import type { DisplayDocs } from './render/pdfjs';
import { ThumbStore, thumbKey, type ThumbKey } from './render/thumbs';
import { dropBeforeId, movedMessage } from './reorder';
import { toSaved, type PdfOptions } from './settings';
import type { WriterClient } from './writer/client';
import { WriterStopped } from './writer/errors';
import type { BuildItem } from './writer/types';
import { zip } from '../../shared/zip';
import pdfLibLicense from './LICENSE-pdf-lib.txt?url';
import pdfjsLicense from './LICENSE-pdfjs.txt?url';
import './pdf.css';

// PDF Toolkit, Arrange pages: files are opened in the browser, their pages shown as previews
// that can be selected, moved, turned and deleted, and the result saved as one PDF, a PDF of
// the selected pages, or several PDFs in a ZIP.

const STORE_KEY = storageKey('pdf');
const THUMB = 140;
const UNDO_LIMIT = 100;
const ACCEPT = meta.fileTypes;

const splitOptions: readonly { value: SplitMode; label: string }[] = [
  { value: 'each', label: 'One file per page' },
  { value: 'every', label: 'Every few pages' },
  { value: 'ranges', label: 'Page ranges' },
];
const sizeOptions: readonly { value: ImagePageSize; label: string }[] = [
  { value: 'a4', label: 'A4' },
  { value: 'letter', label: 'US Letter' },
  { value: 'image', label: 'Same as the image' },
];

/** pdf.js, loaded with the first PDF. */
const loadPdfjs = lazy(() => import('./render/pdfjs'));
/** The writer and its library, loaded with the first file. */
const loadWriter = lazy(() => import('./writer/client'));

interface Notice {
  id: number;
  text: string;
}

export function PdfPage({ initial }: { initial: PdfOptions }) {
  const toast = useToast();
  const [sources, setSources] = useState<readonly Source[]>([]);
  const [pages, setPagesState] = useState<Pages>([]);
  const [undoCount, setUndoCount] = useState(0);
  const [options, setOptions] = useState(initial);
  const [outName, setOutName] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatusText] = useState('');
  const [notices, setNotices] = useState<readonly Notice[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const [activeId, setActiveId] = useState<number | null>(null);
  const [fileDrag, setFileDrag] = useState(false);

  // The latest page list, for code that runs between renders (file reading, shortcuts).
  const pagesRef = useRef<Pages>(pages);
  const sourcesRef = useRef<readonly Source[]>(sources);
  const undoRef = useRef<Pages[]>([]);
  const busyRef = useRef(false);
  const anchor = useRef<number | null>(null);
  const nextId = useRef(1);
  const docs = useRef<DisplayDocs | null>(null);
  const writerRef = useRef<WriterClient | null>(null);
  const adding = useRef<Promise<void>>(Promise.resolve());
  const toolbar = useRef<HTMLDivElement>(null);
  const noticesRef = useRef<HTMLUListElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const touch = useRef<TouchControl | null>(null);
  const announceTimers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const store = useMemo(
    () =>
      new ThumbStore(
        async (key: ThumbKey) => {
          const [source, index] = key.split(':').map(Number) as [number, number];
          const { renderThumbnail } = await loadPdfjs();
          return (
            (await docs.current?.with(source, (doc) => renderThumbnail(doc, index, THUMB))) ?? null
          );
        },
        (key) => pagesRef.current.some((p) => thumbKey(p.source, p.index) === key),
      ),
    [],
  );

  const writer = async () => {
    // A writer whose worker never started holds nothing yet: a new one replaces it.
    if (writerRef.current?.failedToStart()) writerRef.current = null;
    const { startWriter } = await loadWriter();
    clearReload();
    return (writerRef.current ??= startWriter());
  };
  const displayDocs = async () => {
    const { DisplayDocs } = await loadPdfjs();
    clearReload();
    return (docs.current ??= new DisplayDocs());
  };

  const setPages = (next: Pages) => {
    pagesRef.current = next;
    setPagesState(next);
  };
  /** A change that undo can step back from. Returns false (and changes nothing) for null. */
  const commit = (next: Pages | null) => {
    if (!next) return false;
    undoRef.current = [...undoRef.current.slice(-(UNDO_LIMIT - 1)), pagesRef.current];
    setUndoCount(undoRef.current.length);
    setPages(next);
    return true;
  };
  const undo = () => {
    const prev = undoRef.current.pop();
    if (!prev) return;
    setUndoCount(undoRef.current.length);
    setPages(prev);
  };

  // The status line sits above the pages; while it says something, the page count in the
  // toolbar (which stays on screen on phones) says it too.
  const setStatus = (text: string) => setStatusText(text);

  // Messages above the pages. Each is also shown as a toast when the list is scrolled far down.
  const notice = (text: string) => {
    setNotices((list) => [...list, { id: nextId.current++, text }]);
    if ((noticesRef.current?.getBoundingClientRect().top ?? 0) < 0) toast.show(text, 6000);
  };

  /** Removes the reload notice once code loads again. */
  const clearReload = () =>
    setNotices((list) =>
      list.some((x) => x.text === RELOAD_MESSAGE)
        ? list.filter((x) => x.text !== RELOAD_MESSAGE)
        : list,
    );

  /** A notice, unless the same one is already shown. */
  const noticeOnce = (text: string) => {
    setNotices((list) =>
      list.some((x) => x.text === text) ? list : [...list, { id: nextId.current++, text }],
    );
  };

  // Screen readers hear where pages ended up. The text clears a little later, so it is not
  // read out of context.
  const announce = (text: string) => {
    for (const t of announceTimers.current) clearTimeout(t);
    setAnnouncement('');
    announceTimers.current = [
      setTimeout(() => setAnnouncement(text), 30),
      setTimeout(() => setAnnouncement(''), 5000),
    ];
  };

  useEffect(() => {
    saveState(STORE_KEY, toSaved(options));
  }, [options]);

  const sourceMap = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);
  const sourceOf = (p: PageEntry) => sourcesRef.current.find((s) => s.id === p.source) as Source;

  // ----- adding files -----

  const addSource = (source: Source, entries: PageEntry[]) => {
    clearReload();
    sourcesRef.current = [...sourcesRef.current, source];
    setSources(sourcesRef.current);
    // One undo step per file, taken just before its pages appear.
    commit([...pagesRef.current, ...entries]);
  };
  const newSource = (name: string, kind: Source['kind'], count: number): Source => ({
    id: nextId.current++,
    name,
    kind,
    count,
    color: sourceColors[sourcesRef.current.length % sourceColors.length] as string,
  });
  const entriesFor = (source: Source) =>
    Array.from({ length: source.count }, (_, index) => ({
      id: nextId.current++,
      source: source.id,
      index,
      rotation: 0,
      selected: false,
    }));

  const addPdf = async (file: File, bytes: Uint8Array<ArrayBuffer>) => {
    const w = await writer();
    const id = nextId.current++;
    const opened = await w.open(id, bytes);
    if (!opened.ok) {
      if (opened.reason === 'encrypted') {
        const { needsPassword } = await loadPdfjs();
        notice(
          `${file.name}: ` +
            ((await needsPassword(bytes))
              ? 'this PDF needs a password to open, and password-protected files cannot be edited here.'
              : 'this PDF is encrypted to restrict editing or copying, so its pages cannot be copied into a new file here.'),
        );
      } else
        notice(`${file.name}: this PDF looks damaged and could not be read (${opened.message}).`);
      return;
    }
    const display = await displayDocs();
    let numPages: number;
    try {
      numPages = await display.add(id, bytes);
    } catch (e) {
      w.close(id);
      if (needsReload(e)) throw e;
      notice(
        `${file.name}: could not be displayed (${e instanceof Error ? e.message : String(e)}).`,
      );
      return;
    }
    // The previews come from pdf.js and the saved file from the writer. If they disagree about
    // the pages (a damaged page tree), what is shown would not be what is saved.
    if (numPages !== opened.pageCount) {
      display.remove(id);
      w.close(id);
      notice(
        `${file.name}: the page structure of this PDF is damaged (it has ${numPages} pages ` +
          `for display but ${opened.pageCount} for editing), so it cannot be edited safely here. ` +
          'Saving it again with another app may fix it.',
      );
      return;
    }
    const source = { ...newSource(file.name, 'pdf', opened.pageCount), id };
    addSource(source, entriesFor(source));
  };

  const addImage = async (file: File, bytes: Uint8Array<ArrayBuffer>) => {
    const read = await readImage(file, bytes, THUMB);
    if (!read) {
      const heic = /\.(heic|heif)$/i.test(file.name) || /hei[cf]/i.test(file.type);
      notice(
        `${file.name}: ` +
          (heic
            ? 'this browser cannot read HEIC photos (Safari can). Convert it to JPEG first, or open this page in Safari.'
            : 'not a PDF or an image this browser can read.'),
      );
      return;
    }
    const source = newSource(file.name, 'image', 1);
    (await writer()).addImage(source.id, read.image);
    store.set(thumbKey(source.id, 0), read.thumb);
    addSource(source, entriesFor(source));
  };

  const addFiles = (list: readonly File[]) => {
    const files = [...list];
    if (!files.length) return;
    adding.current = adding.current.then(async () => {
      const before = new Set(pagesRef.current.map((p) => p.id));
      for (const file of files) {
        setStatus(`Reading ${file.name}…`);
        try {
          const bytes = await readBytes(file);
          if (looksLikePdf(bytes)) await addPdf(file, bytes);
          else await addImage(file, bytes);
        } catch (e) {
          if (needsReload(e)) noticeOnce(RELOAD_MESSAGE);
          else if (e instanceof WriterStopped) noticeOnce(e.message);
          else notice(`${file.name}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      setStatus('');
      // Brings the first new page into view if it landed off screen, unless a finger is
      // dragging pages.
      const added = pagesRef.current.filter((p) => !before.has(p.id));
      if (added.length && before.size && !touch.current?.dragging()) reveal(added);
    });
  };

  const removeSource = (id: number) => {
    commit(pagesRef.current.filter((p) => p.source !== id));
  };

  // ----- page actions -----

  const cardOf = (id: number) => document.querySelector<HTMLElement>(`.pdf-card[data-id="${id}"]`);
  /** Brings the first of `list` into view, below the toolbar on phones. */
  const reveal = (list: readonly PageEntry[]) => {
    const ids = new Set(list.map((p) => p.id));
    const first = pagesRef.current.find((p) => ids.has(p.id));
    requestAnimationFrame(() => {
      if (first) cardOf(first.id)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  };
  const announceMoved = (ids: readonly number[]) => {
    const set = new Set(ids);
    const at: number[] = [];
    pagesRef.current.forEach((p, i) => {
      if (set.has(p.id)) at.push(i + 1);
    });
    announce(movedMessage(at, pagesRef.current.length));
  };

  const rotate = (ids: readonly number[], by: number) => {
    if (ids.length) commit(rotatePages(pagesRef.current, ids, by));
  };
  const remove = (ids: readonly number[]) => {
    if (!ids.length) return;
    commit(removePages(pagesRef.current, ids));
    toast.show(
      (ids.length === 1 ? 'Page deleted.' : `${ids.length} pages deleted.`) +
        ' Undo with Ctrl/⌘+Z.',
    );
  };
  const moveBefore = (ids: readonly number[], beforeId: number | null) => {
    if (!commit(movePagesBefore(pagesRef.current, ids, beforeId))) return false;
    announceMoved(ids);
    return true;
  };
  const moveBy = (ids: readonly number[], delta: number, steps = 1) => {
    const next = shiftPages(pagesRef.current, ids, delta, steps);
    if (!next) {
      const msg = delta < 0 ? 'Already at the start.' : 'Already at the end.';
      toast.show(msg);
      announce(msg);
      return false;
    }
    commit(next);
    announceMoved(ids);
    return true;
  };

  // After a toolbar move, the moved pages come into view. A button that disables itself
  // (the pages reached the edge) would drop keyboard focus, so focus then goes to the first
  // moved page instead.
  const afterMove = (button: HTMLButtonElement, ids: readonly number[]) => {
    const list = pagesRef.current.filter((p) => ids.includes(p.id));
    reveal(list);
    requestAnimationFrame(() => {
      if (
        button.disabled &&
        (document.activeElement === button || document.activeElement === document.body)
      ) {
        const first = list[0];
        if (first) cardOf(first.id)?.focus({ preventScroll: true });
      }
    });
  };

  const selectAll = () => {
    if (pagesRef.current.length) setPages(setAllSelected(pagesRef.current, true));
  };
  const clearSelection = () => setPages(setAllSelected(pagesRef.current, false));

  const onClickPage = (id: number, range: boolean, add: boolean) => {
    const cur = pagesRef.current;
    const page = cur.find((p) => p.id === id);
    if (!page) return;
    if (range && anchor.current !== null && cur.some((p) => p.id === anchor.current)) {
      setPages(selectRange(cur, anchor.current, id, add));
    } else if (add) {
      setPages(toggleSelected(cur, id));
      anchor.current = id;
    } else {
      const only = page.selected && selectedPages(cur).length === 1;
      setPages(selectOnly(cur, only ? null : id));
      anchor.current = id;
    }
  };

  const onPickUp = (id: number) => {
    const cur = pagesRef.current;
    const page = cur.find((p) => p.id === id);
    const selectedIt = !!page && !page.selected;
    let next = cur;
    if (selectedIt) {
      next = selectOnly(cur, id);
      anchor.current = id;
      setPages(next);
    }
    return { ids: selectedIds(next), selectedIt };
  };

  const onDrop = (ids: number[], target: number, before: boolean) =>
    moveBefore(
      ids,
      dropBeforeId(
        pagesRef.current.map((p) => p.id),
        ids,
        target,
        before,
      ),
    );

  const onAction = (id: number, action: CardAction) => {
    if (action === 'delete') remove([id]);
    else rotate([id], action === 'left' ? -90 : 90);
  };

  const onMoveBy = (id: number, delta: number, steps: number) => {
    const page = pagesRef.current.find((p) => p.id === id);
    if (!page) return false;
    return moveBy(page.selected ? selectedIds(pagesRef.current) : [id], delta, steps);
  };

  // ----- saving -----

  const imageOptions = { size: options.imgSize, margin: options.imgMargin };
  const fallbackName = defaultName(
    pages.map((p) => {
      const s = sourceMap.get(p.source);
      return { name: s?.name ?? '', sourceCount: s?.count ?? 0, rotation: p.rotation };
    }),
  );
  const base = () => outputBase(outName, fallbackName);

  const itemsFor = (list: readonly PageEntry[]): BuildItem[] =>
    list.map((p) =>
      sourceOf(p).kind === 'pdf'
        ? { source: p.source, index: p.index, rotation: p.rotation }
        : { image: p.source, rotation: p.rotation },
    );

  const withBusy = async (label: string, run: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setStatus(label);
    try {
      await run();
    } catch (e) {
      if (needsReload(e)) noticeOnce(RELOAD_MESSAGE);
      else if (e instanceof WriterStopped) noticeOnce(e.message);
      else notice(`Could not build the PDF: ${e instanceof Error ? e.message : String(e)}`);
    }
    busyRef.current = false;
    setBusy(false);
    setStatus('');
  };

  // Everything a save needs is read before the first await, so editing the pages while a file
  // is being built cannot change what comes out.
  const saveList = (list: readonly PageEntry[], suffix = '') => {
    const items = itemsFor(list);
    const opts = imageOptions;
    const name = `${base()}${suffix}.pdf`;
    void withBusy('Building the PDF…', async () => {
      const bytes = await (await writer()).build(items, opts);
      downloadBytes(bytes, name, 'application/pdf');
    });
  };

  const split = splitGroups(options.splitMode, pages.length, options.everyN, options.ranges);
  const runSplit = () => {
    if (!split.groups?.length) return;
    const b = base();
    const opts = imageOptions;
    const seen = new Set<string>();
    const jobs = split.groups.map((g) => ({
      name: uniqueName(groupName(b, g), seen),
      items: itemsFor(g.map((k) => pagesRef.current[k] as PageEntry)),
    }));
    void withBusy(`Building ${jobs.length} PDFs…`, async () => {
      const w = await writer();
      const files = [];
      for (const [i, job] of jobs.entries()) {
        setStatus(`Building PDF ${i + 1} of ${jobs.length}…`);
        files.push({ name: job.name, bytes: await w.build(job.items, opts) });
      }
      const [only] = files;
      if (files.length === 1 && only) downloadBytes(only.bytes, only.name, 'application/pdf');
      else downloadBytes(zip(files), `${b}-split.zip`, 'application/zip');
    });
  };

  // ----- shortcuts, drops on the page, leaving the page -----

  const handlers = useRef({ undo, selectAll, clearSelection, remove, rotate, addFiles });
  handlers.current = { undo, selectAll, clearSelection, remove, rotate, addFiles };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (/^(input|select|textarea)$/i.test(target.tagName)) return;
      const h = handlers.current;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'z') {
        // Shift+Z is redo elsewhere; there is no redo here.
        if (!e.shiftKey) {
          e.preventDefault();
          h.undo();
        }
      } else if (mod && key === 'a' && pagesRef.current.length) {
        e.preventDefault();
        h.selectAll();
      } else if (mod || e.altKey) return;
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        const ids = selectedIds(pagesRef.current);
        if (!ids.length) return;
        e.preventDefault();
        // Keyboard focus stays in the list, on the page now at the deleted one's place.
        const cards = [...document.querySelectorAll<HTMLElement>('.pdf-card')];
        const at = cards.indexOf(document.activeElement as HTMLElement);
        h.remove(ids);
        if (at >= 0)
          requestAnimationFrame(() => {
            const now = [...document.querySelectorAll<HTMLElement>('.pdf-card')];
            now[Math.min(at, now.length - 1)]?.focus();
          });
      } else if (key === 'r') {
        const ids = selectedIds(pagesRef.current);
        if (!ids.length) return;
        e.preventDefault();
        h.rotate(ids, e.shiftKey ? -90 : 90);
      } else if (e.key === 'Escape') {
        if (touch.current?.cancel()) return;
        h.clearSelection();
      }
    };
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
    let depth = 0;
    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setFileDrag(true);
    };
    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setFileDrag(false);
    };
    // Files dropped anywhere on the page are added; the drop area in the empty list handles its
    // own drops.
    const onDragOver = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      depth = 0;
      setFileDrag(false);
      if (!hasFiles(e) || e.defaultPrevented) return;
      e.preventDefault();
      handlers.current.addFiles([...(e.dataTransfer?.files ?? [])]);
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (pagesRef.current.length) e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, []);

  // The toolbar is stuck to the top of the screen on phones; it gets a hairline then.
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const tb = toolbar.current;
        if (!tb) return;
        setStuck(
          getComputedStyle(tb).position === 'sticky' &&
            tb.getBoundingClientRect().top <= 1 &&
            window.scrollY > 0,
        );
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // ----- what the page shows -----

  // The page that holds the list's one tab stop.
  const active = pages.some((p) => p.id === activeId) ? activeId : (pages[0]?.id ?? null);
  const sel = selectedIds(pages);
  const allIds = pages.map((p) => p.id);
  const n = pages.length;
  const count = countText(pages);
  const countFull = status || count.full;
  const countShort = status ? 'Working…' : count.short;
  const canFirst = sel.length > 0 && !!movePagesBefore(pages, sel, allIds[0] ?? null);
  const canLast = sel.length > 0 && !!movePagesBefore(pages, sel, null);
  const canEarlier = sel.length > 0 && !!shiftPages(pages, sel, -1);
  const canLater = sel.length > 0 && !!shiftPages(pages, sel, 1);
  const chips = chipCounts(sources, pages);
  const groups = split.groups?.length ?? 0;

  const toolbarButtons = (
    <div
      ref={toolbar}
      class={stuck ? 'pdf-toolbar pdf-toolbar-stuck' : 'pdf-toolbar'}
      role="toolbar"
      aria-label="Pages"
    >
      <Button
        id="pdf-add"
        variant="primary"
        onClick={() => fileInput.current?.click()}
        aria-label="Add PDFs or images"
      >
        <span>
          Add<span class="pdf-long"> PDFs or images</span>
        </span>
      </Button>
      <span class="pdf-sep" />
      <Button
        id="pdf-earlier"
        disabled={!canEarlier}
        title="Move the selected pages one place earlier (Alt/⌥+← on a focused page)"
        onClick={(e) => {
          const ids = selectedIds(pagesRef.current);
          if (moveBy(ids, -1)) afterMove(e.currentTarget, ids);
        }}
      >
        Move earlier
      </Button>
      <Button
        id="pdf-later"
        disabled={!canLater}
        title="Move the selected pages one place later (Alt/⌥+→ on a focused page)"
        onClick={(e) => {
          const ids = selectedIds(pagesRef.current);
          if (moveBy(ids, 1)) afterMove(e.currentTarget, ids);
        }}
      >
        Move later
      </Button>
      <Button
        id="pdf-first"
        disabled={!canFirst}
        title="Move the selected pages to the start"
        onClick={(e) => {
          const ids = selectedIds(pagesRef.current);
          moveBefore(ids, pagesRef.current[0]?.id ?? null);
          afterMove(e.currentTarget, ids);
        }}
      >
        Move to start
      </Button>
      <Button
        id="pdf-last"
        disabled={!canLast}
        title="Move the selected pages to the end"
        onClick={(e) => {
          const ids = selectedIds(pagesRef.current);
          moveBefore(ids, null);
          afterMove(e.currentTarget, ids);
        }}
      >
        Move to end
      </Button>
      <span class="pdf-sep" />
      <Button
        id="pdf-rotate-left"
        disabled={!sel.length}
        title="Rotate the selected pages left (Shift+R)"
        onClick={() => rotate(selectedIds(pagesRef.current), -90)}
      >
        Rotate left
      </Button>
      <Button
        id="pdf-rotate-right"
        disabled={!sel.length}
        title="Rotate the selected pages right (R)"
        onClick={() => rotate(selectedIds(pagesRef.current), 90)}
      >
        Rotate right
      </Button>
      <Button
        id="pdf-delete"
        disabled={!sel.length}
        title="Delete the selected pages (Delete)"
        onClick={() => remove(selectedIds(pagesRef.current))}
      >
        Delete
      </Button>
      <span class="pdf-sep" />
      <Button
        id="pdf-select-all"
        disabled={!n}
        title="Select all pages (Ctrl/⌘+A)"
        onClick={selectAll}
      >
        Select all
      </Button>
      <Button id="pdf-undo" disabled={!undoCount} title="Undo (Ctrl/⌘+Z)" onClick={undo}>
        Undo
      </Button>
      <span class="pdf-count" title={countFull}>
        <span class="pdf-count-full">{countFull}</span>
        <span class="pdf-count-short" aria-hidden="true">
          {countShort}
        </span>
      </span>
    </div>
  );

  const side = (
    <div class="pdf-side">
      <section aria-labelledby="pdf-save">
        <h2 class="pdf-heading" id="pdf-save">
          Save
        </h2>
        <TextField
          id="pdf-name"
          label="File name"
          value={outName}
          placeholder={fallbackName}
          spellcheck={false}
          autoComplete="off"
          onInput={setOutName}
        />
        <div class="pdf-buttons">
          <Button
            id="pdf-save-all"
            variant="primary"
            disabled={busy || !n}
            onClick={() => saveList(pagesRef.current)}
          >
            Download PDF
          </Button>
          <Button
            id="pdf-save-selected"
            disabled={busy || !sel.length}
            onClick={() => saveList(selectedPages(pagesRef.current), '-selection')}
          >
            Download selected pages
          </Button>
        </div>
      </section>

      <section aria-labelledby="pdf-split">
        <h2 class="pdf-heading" id="pdf-split">
          Split into several PDFs
        </h2>
        <SelectField
          id="pdf-split-mode"
          label="How to split"
          value={options.splitMode}
          options={splitOptions}
          onChange={(splitMode) => setOptions((o) => ({ ...o, splitMode }))}
        />
        {options.splitMode === 'every' && (
          <NumberField
            id="pdf-every"
            label="Pages per file"
            nullable
            min={1}
            step={1}
            value={options.everyN}
            onChange={(everyN) => setOptions((o) => ({ ...o, everyN }))}
            error={n && split.error ? split.error : undefined}
          />
        )}
        {options.splitMode === 'ranges' && (
          <TextField
            id="pdf-ranges"
            label="Page ranges"
            value={options.ranges}
            placeholder="1-3, 4, 5-"
            spellcheck={false}
            autoComplete="off"
            onInput={(ranges) => setOptions((o) => ({ ...o, ranges }))}
            error={n && split.error ? split.error : undefined}
            hint="Page numbers follow the order shown."
          />
        )}
        <p class="pdf-split-info" aria-live="polite">
          {n && groups ? `Makes ${groups} ${groups === 1 ? 'file' : 'files'}.` : ''}
        </p>
        <div class="pdf-buttons">
          <Button id="pdf-split-run" disabled={busy || !n || !!split.error} onClick={runSplit}>
            {groups === 1 ? 'Download PDF' : 'Download ZIP'}
          </Button>
        </div>
      </section>

      <section aria-labelledby="pdf-images">
        <h2 class="pdf-heading" id="pdf-images">
          Image pages
        </h2>
        <SelectField
          id="pdf-img-size"
          label="Page size"
          value={options.imgSize}
          options={sizeOptions}
          onChange={(imgSize) => setOptions((o) => ({ ...o, imgSize }))}
        />
        <CheckboxField
          id="pdf-img-margin"
          label="1 cm margin"
          checked={options.imgMargin}
          onChange={(imgMargin) => setOptions((o) => ({ ...o, imgMargin }))}
          hint="Images are placed whole and centered, on a landscape page when wider than tall."
        />
      </section>
    </div>
  );

  return (
    <PageShell
      title={meta.name}
      description={
        <>
          Merge, split, reorder, rotate and delete pages, and turn images into PDF pages. To fill in
          a form or sign a PDF, use <a href="sign/">Fill &amp; sign</a>.
        </>
      }
    >
      <div class="pdf-layout">
        <div class="pdf-main">
          {toolbarButtons}
          <input
            ref={fileInput}
            id="pdf-file"
            class="ui-visually-hidden"
            type="file"
            tabIndex={-1}
            aria-hidden="true"
            accept={ACCEPT.join(',')}
            multiple
            onChange={(e) => {
              addFiles([...(e.currentTarget.files ?? [])]);
              e.currentTarget.value = '';
            }}
          />
          <ul class="pdf-notices" ref={noticesRef}>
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
          {chips.length > 0 && (
            <ul class="pdf-chips" aria-label="Files">
              {chips.map(({ source, text }) => (
                <li key={source.id}>
                  <span class="pdf-dot" style={{ background: source.color }} />
                  <span class="pdf-chip-name" title={source.name}>
                    {source.name}
                  </span>
                  <span class="pdf-chip-count">{text}</span>
                  <button
                    type="button"
                    class="pdf-chip-remove"
                    aria-label={`Remove the pages of ${source.name}`}
                    title="Remove this file's pages"
                    onClick={() => removeSource(source.id)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p class="pdf-status" aria-live="polite">
            {status}
          </p>
          <p class="ui-visually-hidden" aria-live="polite">
            {announcement}
          </p>
          <div
            class={fileDrag ? 'pdf-workspace pdf-workspace-drag' : 'pdf-workspace'}
            onClick={(e) => {
              const t = e.target as Element;
              if (t === e.currentTarget || t.classList.contains('pdf-grid')) clearSelection();
            }}
          >
            {n === 0 && (
              <div class="pdf-empty">
                <FileDrop
                  multiple
                  accept={ACCEPT}
                  buttonLabel="Choose files"
                  onFiles={addFiles}
                  onReject={addFiles}
                >
                  or drop PDFs and images here
                </FileDrop>
                <p class="ui-hint">
                  Pages from every file show up here. Drag to reorder (on a touch screen, press and
                  hold a page first), click to select, with Shift or Ctrl/⌘ for several.
                </p>
              </div>
            )}
            <Grid
              pages={pages}
              sources={sourceMap}
              store={store}
              activeId={active}
              toolbar={toolbar}
              touch={touch}
              onFocusPage={setActiveId}
              onClickPage={onClickPage}
              onTogglePage={(id) => {
                setPages(toggleSelected(pagesRef.current, id));
                anchor.current = id;
              }}
              onAction={onAction}
              onMoveBy={onMoveBy}
              onPickUp={onPickUp}
              onDrop={onDrop}
              announce={announce}
            />
          </div>
        </div>
        {side}
      </div>
      <p class="pdf-foot ui-hint">
        Shortcuts: arrow keys move between pages, <kbd>Space</kbd> selects, <kbd>Alt/⌥+←</kbd> and{' '}
        <kbd>→</kbd> move pages one place (<kbd>↑</kbd> and <kbd>↓</kbd> one row),{' '}
        <kbd>Ctrl/⌘+A</kbd> selects all, <kbd>R</kbd> and <kbd>Shift+R</kbd> rotate,{' '}
        <kbd>Delete</kbd> removes, <kbd>Ctrl/⌘+Z</kbd> undoes and <kbd>Esc</kbd> clears the
        selection. On a touch screen, press and hold a page to drag it.
      </p>
      <p class="pdf-foot ui-hint">
        Saved files hold nothing from removed pages. To make sure of that, bookmarks and links
        between pages are dropped (web links stay), and form fields keep their look and values but
        can no longer be filled in. Files stay in this browser. Previews by pdf.js (
        <a href={pdfjsLicense}>Apache License 2.0</a>), files written with @cantoo/pdf-lib (
        <a href={pdfLibLicense}>MIT, with the notices of the libraries it uses</a>).
      </p>
      <Toast state={toast} />
    </PageShell>
  );
}
