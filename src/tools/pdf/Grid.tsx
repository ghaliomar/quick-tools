import type { RefObject, TargetedKeyboardEvent, TargetedMouseEvent } from 'preact';
import { memo } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Pages, PageEntry, Source } from './model';
import { pageLabel, pageTitle } from './names';
import { thumbKey, type ThumbStore } from './render/thumbs';
import { Thumb } from './Thumb';

// The page list: one card per page, in order. Pages are selected by click (Shift for a range,
// Ctrl or Command to add or remove one) and moved by dragging with a mouse, by pressing and
// holding on a touch screen, or with Alt and the arrow keys. The list is one tab stop; the
// arrow keys, Home and End move between pages and Space selects.

export type CardAction = 'left' | 'right' | 'delete';

/** Where dragged pages would go: before or after the card `id`. */
interface DropHint {
  id: number;
  before: boolean;
}

/** Lets the page cancel a touch drag (Escape) and know whether one is under way. */
export interface TouchControl {
  cancel: () => boolean;
  dragging: () => boolean;
}

export interface GridProps {
  pages: Pages;
  sources: ReadonlyMap<number, Source>;
  store: ThumbStore;
  activeId: number | null;
  /** The toolbar, which stays at the top of the screen on phones and covers the list. */
  toolbar: RefObject<HTMLElement | null>;
  touch: RefObject<TouchControl | null>;
  onFocusPage: (id: number) => void;
  onClickPage: (id: number, range: boolean, add: boolean) => void;
  onTogglePage: (id: number) => void;
  onAction: (id: number, action: CardAction) => void;
  /** Alt and an arrow key: moves the page, or the selection it is part of. */
  onMoveBy: (id: number, delta: number, steps: number) => boolean;
  /**
   * A drag starts on `id`: selects it alone unless it is selected already. Returns the ids
   * being moved and whether the press selected the page.
   */
  onPickUp: (id: number) => { ids: number[]; selectedIt: boolean };
  /** Drops `ids` before or after `target`. Returns false when the order did not change. */
  onDrop: (ids: number[], target: number, before: boolean) => boolean;
  announce: (text: string) => void;
}

const ICONS: Record<CardAction, string> = {
  left: 'M4 12a8 8 0 1 0 2.3-5.6M4 4v5h5',
  right: 'M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5',
  delete: 'M6 6l12 12M18 6L6 18',
};
const ACTION_LABELS: Record<CardAction, string> = {
  left: 'Rotate left',
  right: 'Rotate right',
  delete: 'Delete page',
};

interface CardProps {
  page: PageEntry;
  position: number;
  source: Source;
  store: ThumbStore;
  active: boolean;
  drop: 'before' | 'after' | null;
  dragging: boolean;
}

const Card = memo(function Card({
  page,
  position,
  source,
  store,
  active,
  drop,
  dragging,
}: CardProps) {
  const label = pageLabel(source.name, source.kind, page.index);
  const classes = ['pdf-card'];
  if (drop) classes.push(`pdf-drop-${drop}`);
  if (dragging) classes.push('pdf-dragging');
  return (
    <li
      class={classes.join(' ')}
      role="option"
      tabIndex={active ? 0 : -1}
      draggable
      data-id={page.id}
      aria-selected={page.selected ? 'true' : 'false'}
      title={pageTitle(label, page.rotation)}
    >
      <span class="pdf-num" aria-hidden="true">
        {position}
      </span>
      {/* The page's own buttons are for the mouse. The keyboard and screen readers have the
          toolbar and the shortcuts, so these are not focusable and stay out of the
          accessibility tree. */}
      <div class="pdf-card-tools" aria-hidden="true">
        {(['left', 'right', 'delete'] as const).map((act) => (
          <span key={act} class="pdf-card-tool" data-act={act} title={ACTION_LABELS[act]}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={ICONS[act]} />
            </svg>
          </span>
        ))}
      </div>
      <Thumb store={store} thumb={thumbKey(page.source, page.index)} rotation={page.rotation} />
      <div class="pdf-meta">
        <span class="pdf-dot" style={{ background: source.color }} />
        <span class="pdf-label">
          <span class="ui-visually-hidden">Page {position}: </span>
          {label}
          {page.rotation ? (
            <span class="ui-visually-hidden">, rotated {page.rotation} degrees</span>
          ) : null}
        </span>
      </div>
    </li>
  );
});

const LONG_PRESS = 400;
const SLOP = 10;

interface TouchState {
  pointer: number;
  card: HTMLElement;
  x0: number;
  y0: number;
  x: number;
  y: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  dragging: boolean;
  moved: boolean;
  selectedIt: boolean;
  px: number;
  py: number;
  ids: number[];
  ghost: HTMLElement | null;
  raf: number;
  last: number;
}

export function Grid(props: GridProps) {
  const { pages, sources, store, activeId } = props;
  const list = useRef<HTMLOListElement>(null);
  const [hint, setHint] = useState<DropHint | null>(null);
  const [draggingIds, setDraggingIds] = useState<ReadonlySet<number>>(new Set());
  const latest = useRef(props);
  latest.current = props;
  const hintRef = useRef(hint);
  hintRef.current = hint;
  // Pages in a row, measured from the layout; set once the list is in the page.
  const columnsRef = useRef<() => number>(() => 1);

  useEffect(() => {
    const grid = list.current;
    if (!grid) return;
    const p = () => latest.current;
    const cards = () => [...grid.querySelectorAll<HTMLElement>('.pdf-card')];
    const idOf = (el: Element) => Number((el as HTMLElement).dataset.id);
    const showHint = (next: DropHint | null) => {
      const cur = hintRef.current;
      if (cur?.id === next?.id && cur?.before === next?.before) return;
      hintRef.current = next;
      setHint(next);
    };

    // Where the visible part of the list starts: below the toolbar while it is stuck at the
    // top (phones and small tablets), else the top of the window.
    const toolbarBottom = () => {
      const tb = p().toolbar.current;
      if (!tb) return 0;
      const r = tb.getBoundingClientRect();
      return getComputedStyle(tb).position === 'sticky' && r.top <= 1 && window.scrollY > 0
        ? r.bottom
        : 0;
    };

    // The card nearest the pointer, and which side of it the pages would go. First the row
    // nearest the pointer, then the nearest card in that row, so a drop past the end of a
    // short last row goes after its last card. Cards hidden behind the stuck toolbar are left
    // out, so the insert line is always where it can be seen.
    const nearestCard = (x: number, y: number): DropHint | null => {
      let all = cards().map((c) => ({ c, r: c.getBoundingClientRect(), dy: 0 }));
      const top = toolbarBottom();
      if (top > 0) {
        const visible = all.filter((o) => o.r.bottom > top + 8);
        if (visible.length) all = visible;
      }
      let rowDy = Infinity;
      for (const o of all) {
        o.dy = y < o.r.top ? o.r.top - y : y > o.r.bottom ? y - o.r.bottom : 0;
        rowDy = Math.min(rowDy, o.dy);
      }
      let best: DropHint | null = null;
      let bestDx = Infinity;
      for (const o of all) {
        if (o.dy > rowDy + 1) continue;
        const dx = x < o.r.left ? o.r.left - x : x > o.r.right ? x - o.r.right : 0;
        if (dx < bestDx) {
          bestDx = dx;
          best = { id: idOf(o.c), before: x < o.r.left + o.r.width / 2 };
        }
      }
      return best;
    };

    const columns = () => {
      const kids = cards();
      const top = kids[0]?.offsetTop ?? 0;
      let n = 0;
      while (n < kids.length && kids[n]?.offsetTop === top) n++;
      return Math.max(1, n);
    };

    // ----- mouse: native drag and drop -----
    let dragIds: number[] | null = null;
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
    const onDragStart = (e: DragEvent) => {
      const card = (e.target as Element).closest<HTMLElement>('.pdf-card');
      if (!card || !e.dataTransfer) return;
      dragIds = p().onPickUp(idOf(card)).ids;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', 'pages');
      setDraggingIds(new Set(dragIds));
    };
    const onDragEnd = () => {
      dragIds = null;
      setDraggingIds(new Set());
      showHint(null);
    };
    const workspace = grid.parentElement;
    const onDragOver = (e: DragEvent) => {
      if (!dragIds || hasFiles(e)) return;
      e.preventDefault();
      showHint(nearestCard(e.clientX, e.clientY));
    };
    const onDragLeave = (e: DragEvent) => {
      if (!workspace?.contains(e.relatedTarget as Node | null)) showHint(null);
    };
    const onDrop = (e: DragEvent) => {
      if (!dragIds || hasFiles(e)) return;
      e.preventDefault();
      const hit = nearestCard(e.clientX, e.clientY);
      const ids = dragIds;
      showHint(null);
      if (hit) p().onDrop(ids, hit.id, hit.before);
    };

    // ----- touch: press and hold, then drag -----
    // HTML drag and drop does not work with fingers, so a long press picks the pages up (the
    // pressed page, or the selection it is part of), a small preview follows the finger, the
    // same insert line shows where they will go, and lifting the finger drops them. Moving
    // before the press completes is a scroll, which the browser handles as usual.
    let touch: TouchState | null = null;
    // The click that ends a touch drag is swallowed. It follows the lift at once, so the flag
    // also lapses after a second, and the next press clears it.
    let suppressClick = 0;
    const swallowing = () => suppressClick && Date.now() - suppressClick < 1000;

    const endTouch = (drop: boolean) => {
      if (!touch) return;
      const t = touch;
      touch = null;
      clearTimeout(t.timer);
      cancelAnimationFrame(t.raf);
      t.ghost?.remove();
      document.documentElement.classList.remove('pdf-touch-dragging');
      if (!t.dragging) return;
      suppressClick = Date.now();
      setDraggingIds(new Set());
      showHint(null);
      // Lifting the finger without moving it is "never mind", not a drop; a press that only
      // selected the page is just a selection.
      if (drop && !t.moved && t.selectedIt) return p().announce('');
      if (!drop || !t.moved) return p().announce('Move cancelled.');
      const hit = nearestCard(t.x, t.y);
      if (!hit || !p().onDrop(t.ids, hit.id, hit.before))
        p().announce(t.ids.length === 1 ? 'Page not moved.' : 'Pages not moved.');
    };

    // The pressed page's preview, drawn upright for its rotation.
    const makeGhost = (page: PageEntry | undefined, count: number) => {
      const g = document.createElement('div');
      g.className = 'pdf-ghost';
      g.setAttribute('aria-hidden', 'true');
      const c = page && p().store.get(thumbKey(page.source, page.index));
      if (c) {
        const r = ((page.rotation % 360) + 360) % 360;
        const side = r === 90 || r === 270;
        const copy = document.createElement('canvas');
        copy.width = side ? c.height : c.width;
        copy.height = side ? c.width : c.height;
        const ctx = copy.getContext('2d');
        if (ctx) {
          ctx.translate(copy.width / 2, copy.height / 2);
          ctx.rotate((r * Math.PI) / 180);
          ctx.drawImage(c, -c.width / 2, -c.height / 2);
        }
        g.appendChild(copy);
      } else {
        const ph = document.createElement('div');
        ph.className = 'pdf-placeholder';
        g.appendChild(ph);
      }
      if (count > 1) {
        const n = document.createElement('span');
        n.className = 'pdf-ghost-count';
        n.textContent = String(count);
        g.appendChild(n);
      }
      document.body.appendChild(g);
      return g;
    };
    // Above the finger, kept on screen sideways, and below the finger near the top.
    const placeGhost = () => {
      if (!touch?.ghost) return;
      const g = touch.ghost;
      const w = g.offsetWidth || 80;
      const h = g.offsetHeight || 100;
      const vw = document.documentElement.clientWidth;
      g.style.left = `${Math.max(w / 2 + 4, Math.min(vw - w / 2 - 4, touch.x))}px`;
      g.style.top = `${touch.y}px`;
      g.classList.toggle('pdf-ghost-below', touch.y < h * 1.1 + 8);
    };
    const edgeZone = () => Math.max(24, Math.min(64, window.innerHeight * 0.12));
    const startTouchDrag = () => {
      const t = touch;
      if (!t) return;
      const id = idOf(t.card);
      const picked = p().onPickUp(id);
      t.selectedIt = picked.selectedIt;
      t.dragging = true;
      t.moved = false;
      t.px = t.x;
      t.py = t.y;
      t.ids = picked.ids;
      setDraggingIds(new Set(t.ids));
      document.documentElement.classList.add('pdf-touch-dragging');
      t.ghost = makeGhost(
        p().pages.find((pg) => pg.id === id),
        t.ids.length,
      );
      placeGhost();
      showHint(nearestCard(t.x, t.y));
      try {
        navigator.vibrate?.(15);
      } catch {
        // Not allowed here.
      }
      p().announce(
        (t.ids.length === 1 ? 'Page picked up.' : `${t.ids.length} pages picked up.`) +
          ' Move the finger and lift it to drop.',
      );
      // Scrolls while the finger rests near the top or bottom of the screen, once it has
      // moved since the pickup: faster the deeper into the edge zone, up to 1200 px a second.
      t.last = 0;
      const tick = (ts?: number) => {
        if (touch !== t) return;
        const dt = t.last && ts ? Math.min(50, ts - t.last) : 0;
        t.last = ts ?? 0;
        if (t.moved && dt) {
          // The top zone starts below the toolbar while it is stuck there.
          const h = window.innerHeight;
          const ez = edgeZone();
          const top = toolbarBottom();
          let depth =
            t.y < top + ez ? -(top + ez - t.y) / ez : t.y > h - ez ? (t.y - (h - ez)) / ez : 0;
          if (depth) {
            depth = Math.max(-1, Math.min(1, depth));
            window.scrollBy(0, Math.round((depth * 1200 * dt) / 1000));
            showHint(nearestCard(t.x, t.y));
          }
        }
        t.raf = requestAnimationFrame(tick);
      };
      tick();
    };

    const onPointerDown = (e: PointerEvent) => {
      const card = (e.target as Element).closest<HTMLElement>('.pdf-card');
      if (!card) return;
      // Only the mouse and pens use native drag and drop; for fingers it would compete.
      card.draggable = e.pointerType !== 'touch';
      suppressClick = 0;
      if (e.pointerType !== 'touch' || touch) return;
      if ((e.target as Element).closest('[data-act]') || !e.isPrimary) return;
      touch = {
        pointer: e.pointerId,
        card,
        x0: e.clientX,
        y0: e.clientY,
        x: e.clientX,
        y: e.clientY,
        timer: setTimeout(startTouchDrag, LONG_PRESS),
        dragging: false,
        moved: false,
        selectedIt: false,
        px: 0,
        py: 0,
        ids: [],
        ghost: null,
        raf: 0,
        last: 0,
      };
    };
    // The drag's pointer events are followed on the window, so the drag still ends properly
    // when the finger leaves the list.
    const onPointerMove = (e: PointerEvent) => {
      if (!touch || e.pointerId !== touch.pointer) return;
      touch.x = e.clientX;
      touch.y = e.clientY;
      if (!touch.dragging) {
        if (Math.abs(touch.x - touch.x0) > SLOP || Math.abs(touch.y - touch.y0) > SLOP)
          endTouch(false);
        return;
      }
      if (
        !touch.moved &&
        (Math.abs(touch.x - touch.px) > SLOP || Math.abs(touch.y - touch.py) > SLOP)
      )
        touch.moved = true;
      placeGhost();
      showHint(nearestCard(touch.x, touch.y));
    };
    const onPointerUp = (e: PointerEvent) => {
      if (touch && e.pointerId === touch.pointer) endTouch(true);
    };
    const onPointerCancel = (e: PointerEvent) => {
      if (touch && e.pointerId === touch.pointer) endTouch(false);
    };
    const onLostCapture = (e: PointerEvent) => {
      if (touch && e.pointerId === touch.pointer && !touch.card.isConnected) endTouch(false);
    };
    // Any other finger, anywhere on the page, cancels.
    const onOtherPointer = (e: PointerEvent) => {
      if (touch && e.pointerId !== touch.pointer) endTouch(false);
    };
    const onTouchStartDoc = (e: TouchEvent) => {
      if (touch && e.touches.length > 1) endTouch(false);
    };
    // While pages are dragged, the finger must not scroll the page (that would also cancel the
    // pointer). The listener has to exist before the touch starts to be able to stop it.
    const onTouchMove = (e: TouchEvent) => {
      if (touch?.dragging && e.cancelable) e.preventDefault();
    };
    // A touch that lands while the page is still coasting from a swipe cannot stop it (its
    // events are not cancelable), so it must not become a long press either.
    const onTouchStart = (e: TouchEvent) => {
      if (touch && !touch.dragging && !e.cancelable) endTouch(false);
    };
    // A long press opens a context menu on some phones, and lifting the finger fires a click.
    const onContextMenu = (e: Event) => {
      if (touch || swallowing()) e.preventDefault();
    };
    const onClickCapture = (e: Event) => {
      if (swallowing()) {
        suppressClick = 0;
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    };

    latest.current.touch.current = {
      cancel: () => {
        if (!touch) return false;
        endTouch(false);
        return true;
      },
      dragging: () => !!touch?.dragging,
    };

    const opts = { capture: true };
    grid.addEventListener('dragstart', onDragStart);
    grid.addEventListener('dragend', onDragEnd);
    workspace?.addEventListener('dragover', onDragOver);
    workspace?.addEventListener('dragleave', onDragLeave);
    workspace?.addEventListener('drop', onDrop);
    grid.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, opts);
    window.addEventListener('pointerup', onPointerUp, opts);
    window.addEventListener('pointercancel', onPointerCancel, opts);
    window.addEventListener('lostpointercapture', onLostCapture, opts);
    document.addEventListener('pointerdown', onOtherPointer, opts);
    document.addEventListener('touchstart', onTouchStartDoc, { passive: true, capture: true });
    grid.addEventListener('touchmove', onTouchMove, { passive: false });
    grid.addEventListener('touchstart', onTouchStart, { passive: true });
    grid.addEventListener('contextmenu', onContextMenu);
    grid.addEventListener('click', onClickCapture, opts);
    // Kept for the keyboard handler below.
    columnsRef.current = columns;
    return () => {
      endTouch(false);
      grid.removeEventListener('dragstart', onDragStart);
      grid.removeEventListener('dragend', onDragEnd);
      workspace?.removeEventListener('dragover', onDragOver);
      workspace?.removeEventListener('dragleave', onDragLeave);
      workspace?.removeEventListener('drop', onDrop);
      grid.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove, opts);
      window.removeEventListener('pointerup', onPointerUp, opts);
      window.removeEventListener('pointercancel', onPointerCancel, opts);
      window.removeEventListener('lostpointercapture', onLostCapture, opts);
      document.removeEventListener('pointerdown', onOtherPointer, opts);
      document.removeEventListener('touchstart', onTouchStartDoc, { capture: true });
      grid.removeEventListener('touchmove', onTouchMove);
      grid.removeEventListener('touchstart', onTouchStart);
      grid.removeEventListener('contextmenu', onContextMenu);
      grid.removeEventListener('click', onClickCapture, opts);
    };
  }, []);

  const onClick = (e: TargetedMouseEvent<HTMLOListElement>) => {
    const target = e.target as Element;
    const card = target.closest<HTMLElement>('.pdf-card');
    if (!card) return;
    const id = Number(card.dataset.id);
    const act = target.closest<HTMLElement>('[data-act]');
    if (act) {
      e.stopPropagation();
      props.onAction(id, act.dataset.act as CardAction);
      return;
    }
    props.onClickPage(id, e.shiftKey, e.ctrlKey || e.metaKey);
  };

  const onKeyDown = (e: TargetedKeyboardEvent<HTMLOListElement>) => {
    const card = (e.target as Element).closest<HTMLElement>('.pdf-card');
    if (!card || e.target !== card) return;
    const kids = [...e.currentTarget.querySelectorAll<HTMLElement>('.pdf-card')];
    const at = kids.indexOf(card);
    const id = Number(card.dataset.id);
    // Alt and the arrow keys move pages: the selection if this page is part of it, otherwise
    // this page. Left and Right by one place, Up and Down by one row. (In a list, Option and
    // an arrow means nothing on macOS; on Windows and Linux, Alt with Left or Right would go
    // back or forward.)
    if (e.altKey && !e.ctrlKey && !e.metaKey && /^Arrow(Left|Right|Up|Down)$/.test(e.key)) {
      e.preventDefault();
      const back = e.key === 'ArrowLeft' || e.key === 'ArrowUp';
      const steps = e.key === 'ArrowUp' || e.key === 'ArrowDown' ? columnsRef.current() : 1;
      if (props.onMoveBy(id, back ? -1 : 1, steps)) {
        requestAnimationFrame(() =>
          list.current?.querySelector<HTMLElement>(`.pdf-card[data-id="${id}"]`)?.focus(),
        );
      }
      return;
    }
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      props.onTogglePage(id);
      return;
    }
    let to: number;
    if (e.key === 'ArrowRight') to = at + 1;
    else if (e.key === 'ArrowLeft') to = at - 1;
    else if (e.key === 'ArrowDown') to = at + columnsRef.current();
    else if (e.key === 'ArrowUp') to = at - columnsRef.current();
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = kids.length - 1;
    else return;
    // As in the listbox pattern, Ctrl or Command with an arrow also moves focus, and must not
    // reach the browser, where Command and Left is Back.
    e.preventDefault();
    kids[Math.max(0, Math.min(kids.length - 1, to))]?.focus();
  };

  return (
    <ol
      ref={list}
      class="pdf-grid"
      role="listbox"
      aria-multiselectable="true"
      aria-orientation="horizontal"
      aria-label="Pages in order. Arrow keys move between pages, Space selects, Alt with the arrow keys moves pages."
      onClick={onClick}
      onKeyDown={onKeyDown}
      onFocusIn={(e) => {
        const card = (e.target as Element).closest<HTMLElement>('.pdf-card');
        if (card) props.onFocusPage(Number(card.dataset.id));
      }}
    >
      {pages.map((page, i) => {
        const source = sources.get(page.source);
        if (!source) return null;
        return (
          <Card
            key={page.id}
            page={page}
            position={i + 1}
            source={source}
            store={store}
            active={page.id === activeId}
            drop={hint?.id === page.id ? (hint.before ? 'before' : 'after') : null}
            dragging={draggingIds.has(page.id)}
          />
        );
      })}
    </ol>
  );
}
