import type { PageDrawing } from '../render/pdfjs';

// The pictures of the pages in Fill & sign. Pages near the screen are drawn; pages far away
// give their pictures back (large PDFs would otherwise hold hundreds of megabytes of canvases)
// and are drawn again when they come back. Each page has a slot element that holds its canvas.

const NEAR = '600px 0px';
const FAR = 2400;

interface Slot {
  element: HTMLElement;
  scale: number;
  /** The scale of the picture shown, or 0. */
  shown: number;
  drawing: PageDrawing | null;
  /** Goes up whenever a drawing in progress must be dropped. */
  gen: number;
}

export class PageCanvases {
  #slots = new Map<number, Slot>();
  #byElement = new Map<Element, number>();
  #near: IntersectionObserver | null = null;
  #far: IntersectionObserver | null = null;
  #draw: (index: number, scale: number) => Promise<PageDrawing | null>;
  #onDrawn: () => void;

  /** `draw` makes the picture of a page; `onDrawn` is called after each picture is shown. */
  constructor(
    draw: (index: number, scale: number) => Promise<PageDrawing | null>,
    onDrawn: () => void,
  ) {
    this.#draw = draw;
    this.#onDrawn = onDrawn;
    if (typeof IntersectionObserver === 'undefined') return;
    this.#near = new IntersectionObserver(
      (entries) => {
        // One batch can hold several entries per page (fast scrolling): only the latest counts.
        const last = new Map<Element, IntersectionObserverEntry>();
        for (const e of entries) last.set(e.target, e);
        for (const e of last.values()) {
          const index = this.#byElement.get(e.target);
          if (e.isIntersecting && index !== undefined) void this.#render(index);
        }
      },
      { rootMargin: NEAR },
    );
    this.#far = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const index = this.#byElement.get(e.target);
          if (!e.isIntersecting && index !== undefined) this.release(index);
        }
      },
      { rootMargin: `${FAR}px 0px` },
    );
  }

  /** Starts showing page `index` in `element` at `scale`. */
  attach(index: number, element: HTMLElement, scale: number): void {
    const old = this.#slots.get(index);
    if (old && old.element !== element) this.detach(index);
    let slot = this.#slots.get(index);
    if (!slot) {
      slot = { element, scale, shown: 0, drawing: null, gen: 0 };
      this.#slots.set(index, slot);
      this.#byElement.set(element, index);
      this.#far?.observe(element);
    }
    this.setScale(index, scale);
  }

  detach(index: number): void {
    const slot = this.#slots.get(index);
    if (!slot) return;
    this.release(index);
    this.#near?.unobserve(slot.element);
    this.#far?.unobserve(slot.element);
    this.#byElement.delete(slot.element);
    this.#slots.delete(index);
  }

  /** A new scale: the page is drawn again when it is near the screen. */
  setScale(index: number, scale: number): void {
    const slot = this.#slots.get(index);
    if (!slot) return;
    if (slot.shown === scale && slot.scale === scale) return;
    slot.scale = scale;
    // Observing again makes the observer report visibility afresh, so resized pages redraw.
    if (this.#near) {
      this.#near.unobserve(slot.element);
      this.#near.observe(slot.element);
    } else void this.#render(index);
  }

  /** True when page `index` shows a picture. */
  shown(index: number): boolean {
    return !!this.#slots.get(index)?.shown;
  }

  #isNear(element: HTMLElement): boolean {
    const r = element.getBoundingClientRect();
    return r.bottom > -FAR && r.top < window.innerHeight + FAR;
  }

  async #render(index: number): Promise<void> {
    const slot = this.#slots.get(index);
    if (!slot || slot.shown === slot.scale) return;
    slot.drawing?.cancel();
    slot.drawing = null;
    const gen = ++slot.gen;
    const scale = slot.scale;
    let drawing: PageDrawing | null;
    try {
      drawing = await this.#draw(index, scale);
    } catch {
      return;
    }
    if (!drawing) return;
    if (slot.gen !== gen) {
      drawing.cancel();
      return;
    }
    slot.drawing = drawing;
    try {
      await drawing.done;
    } catch {
      if (slot.drawing === drawing) slot.drawing = null;
      return;
    }
    if (slot.drawing === drawing) slot.drawing = null;
    const canvas = drawing.canvas;
    // Released or redrawn meanwhile, or scrolled far away: dropped rather than kept.
    if (slot.gen !== gen || this.#slots.get(index) !== slot || !this.#isNear(slot.element)) {
      canvas.width = canvas.height = 0;
      return;
    }
    canvas.className = 'sign-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    const old = slot.element.querySelector('canvas');
    if (old) {
      old.width = old.height = 0;
      old.replaceWith(canvas);
    } else slot.element.append(canvas);
    slot.shown = scale;
    slot.element.dataset.drawn = 'true';
    this.#onDrawn();
  }

  /** Gives the page's picture back, and cancels a drawing in progress. */
  release(index: number): void {
    const slot = this.#slots.get(index);
    if (!slot) return;
    slot.gen++;
    slot.drawing?.cancel();
    slot.drawing = null;
    slot.shown = 0;
    const old = slot.element.querySelector('canvas');
    if (old) {
      // Frees its memory now, not at garbage collection.
      old.width = old.height = 0;
      old.remove();
    }
    delete slot.element.dataset.drawn;
  }

  /** Stops everything. */
  clear(): void {
    for (const index of [...this.#slots.keys()]) this.detach(index);
  }
}
