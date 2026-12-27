import { useEffect, useRef } from 'preact/hooks';
import type { ThumbKey, ThumbStore } from './render/thumbs';

/**
 * A page preview. The canvas comes from the store and is moved into the box as it is, so the
 * box has no children of its own for Preact to manage.
 */
export function Thumb({
  store,
  thumb,
  rotation,
}: {
  store: ThumbStore;
  thumb: ThumbKey;
  rotation: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const turn = useRef(rotation);
  turn.current = rotation;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const show = (canvas: HTMLCanvasElement) => {
      canvas.style.transform = `rotate(${turn.current}deg)`;
      el.replaceChildren(canvas);
    };
    const ready = store.get(thumb);
    if (ready) {
      show(ready);
      return;
    }
    const placeholder = document.createElement('div');
    placeholder.className = 'pdf-placeholder';
    el.replaceChildren(placeholder);
    const stop = store.subscribe(thumb, show);
    store.watch(el, thumb);
    return () => {
      stop();
      store.unwatch(el);
    };
  }, [store, thumb]);

  useEffect(() => {
    const canvas = box.current?.querySelector('canvas');
    if (canvas) canvas.style.transform = `rotate(${rotation}deg)`;
  }, [rotation]);

  return <div class="pdf-thumb" ref={box} />;
}
