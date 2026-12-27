import { useEffect, useRef } from 'preact/hooks';
import { dragTo, resizeFromCorner, type Corner, type PageSize } from './placement';
import type { Placed } from './placed';
import { drawPlacedText } from './placed';

// A signature or text placed on a page. Drag it to move it, drag a corner handle to resize it
// (proportions kept). The keys are handled by the page, which knows about the other pages.

export interface PlacedBoxProps {
  item: Placed;
  scale: number;
  page: PageSize;
  selected: boolean;
  /** Bottom edge of the sticky toolbar, in CSS pixels from the top of the window. */
  topEdge: () => number;
  onSelect: (id: number) => void;
  onChange: (item: Placed, done: boolean) => void;
  onKey: (item: Placed, e: KeyboardEvent) => void;
  onRemove: (item: Placed) => void;
  /** True when this item should take focus now (it is new, or moved to this page). */
  takeFocus: (id: number) => boolean;
  hintId: string;
}

const corners: Corner[] = ['nw', 'ne', 'sw', 'se'];
const px = (n: number) => `${n}px`;

export function PlacedBox({
  item,
  scale: s,
  page,
  selected,
  topEdge,
  onSelect,
  onChange,
  onKey,
  onRemove,
  takeFocus,
  hintId,
}: PlacedBoxProps) {
  const el = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!takeFocus(item.id)) return;
    el.current?.focus({ preventScroll: true });
    el.current?.scrollIntoView({ block: 'nearest' });
  });

  // Text is drawn on a canvas at the screen's density, as it will be saved.
  useEffect(() => {
    if (item.kind === 'text' && canvas.current) drawPlacedText(canvas.current, item, s);
  }, [item.kind, item.text, item.size, item.color, item.w, item.h, s]);

  const startPointer = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const target = e.target as HTMLElement;
    if (target.closest('.sign-placed-remove')) return;
    e.preventDefault();
    e.stopPropagation();
    const box = el.current;
    if (!box) return;
    box.focus({ preventScroll: true });
    onSelect(item.id);
    const corner = target.dataset.corner as Corner | undefined;
    const start = { ...item };
    const sx = e.clientX;
    const sy = e.clientY;
    const scroll0 = window.scrollY;
    let last: { x: number; y: number } | null = null;
    let timer = 0;
    let current = item;
    box.setPointerCapture(e.pointerId);
    const apply = (cx: number, cy: number) => {
      const dx = (cx - sx) / s;
      const dy = (cy - sy + window.scrollY - scroll0) / s;
      current = corner
        ? resizeFromCorner(start, corner, dx, dy, page)
        : dragTo(start, dx, dy, page);
      onChange(current, false);
    };
    // Near the toolbar or the bottom of the window the page scrolls, and the item comes along.
    const edgeScroll = () => {
      timer = 0;
      if (!last) return;
      const top = topEdge() + 24;
      const bottom = window.innerHeight - 24;
      let v = 0;
      if (last.y < top) v = -Math.min(18, (top - last.y) / 2 + 4);
      else if (last.y > bottom) v = Math.min(18, (last.y - bottom) / 2 + 4);
      if (!v) return;
      window.scrollBy(0, v);
      apply(last.x, last.y);
      timer = requestAnimationFrame(edgeScroll);
    };
    const move = (ev: PointerEvent) => {
      last = { x: ev.clientX, y: ev.clientY };
      if (!timer) timer = requestAnimationFrame(edgeScroll);
      apply(ev.clientX, ev.clientY);
    };
    const up = () => {
      box.removeEventListener('pointermove', move);
      box.removeEventListener('pointerup', up);
      box.removeEventListener('pointercancel', up);
      if (timer) cancelAnimationFrame(timer);
      last = null;
      onChange(current, true);
      box.scrollIntoView({ block: 'nearest' });
    };
    box.addEventListener('pointermove', move);
    box.addEventListener('pointerup', up);
    box.addEventListener('pointercancel', up);
  };

  const what = item.kind === 'text' ? `Text “${item.text ?? ''}”` : 'Signature';
  return (
    <div
      ref={el}
      class={selected ? 'sign-placed sign-placed-selected' : 'sign-placed'}
      role="group"
      aria-roledescription={item.kind === 'text' ? 'placed text' : 'placed signature'}
      aria-label={`${what} on page ${item.page + 1}`}
      aria-describedby={hintId}
      tabIndex={0}
      data-id={item.id}
      data-kind={item.kind}
      data-view={[item.x, item.y, item.w, item.h].join(' ')}
      style={{
        left: px(item.x * s),
        top: px(item.y * s),
        width: px(item.w * s),
        height: px(item.h * s),
      }}
      onPointerDown={startPointer}
      onKeyDown={(e) => onKey(item, e)}
      onFocus={() => onSelect(item.id)}
    >
      {item.kind === 'image' ? (
        <img src={item.url} alt="" draggable={false} />
      ) : (
        <canvas ref={canvas} aria-hidden="true" />
      )}
      {corners.map((c) => (
        <span key={c} class={`sign-handle sign-handle-${c}`} data-corner={c} aria-hidden="true" />
      ))}
      <button
        type="button"
        class="sign-placed-remove"
        tabIndex={-1}
        aria-label="Remove"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onRemove(item);
        }}
      >
        ×
      </button>
    </div>
  );
}
