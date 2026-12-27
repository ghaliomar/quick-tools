// Page previews, drawn as their cards come near the screen, one at a time, and kept for as
// long as the page is open. A preview belongs to a page of a file ("source:index"), so a page
// that is deleted and brought back by undo shows the same one.

export type ThumbKey = `${number}:${number}`;

export const thumbKey = (source: number, index: number): ThumbKey => `${source}:${index}`;

type Listener = (canvas: HTMLCanvasElement) => void;

export class ThumbStore {
  #canvases = new Map<ThumbKey, HTMLCanvasElement>();
  #listeners = new Map<ThumbKey, Set<Listener>>();
  #queue: ThumbKey[] = [];
  #rendering = false;
  #observer: IntersectionObserver | null = null;
  #observed = new Map<Element, ThumbKey>();
  #draw: (key: ThumbKey) => Promise<HTMLCanvasElement | null>;
  #wanted: (key: ThumbKey) => boolean;

  /**
   * `draw` makes the preview of a key, or returns null when it cannot (the file is gone).
   * `wanted` says whether a key is still on the page, so previews of pages removed while they
   * waited are skipped.
   */
  constructor(
    draw: (key: ThumbKey) => Promise<HTMLCanvasElement | null>,
    wanted: (key: ThumbKey) => boolean,
  ) {
    this.#draw = draw;
    this.#wanted = wanted;
    if (typeof IntersectionObserver !== 'undefined') {
      this.#observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const key = this.#observed.get(entry.target);
            this.unwatch(entry.target);
            if (key) this.request(key);
          }
        },
        { rootMargin: '400px' },
      );
    }
  }

  get(key: ThumbKey): HTMLCanvasElement | undefined {
    return this.#canvases.get(key);
  }

  /** Stores a preview made elsewhere (images are drawn when they are read). */
  set(key: ThumbKey, canvas: HTMLCanvasElement): void {
    this.#canvases.set(key, canvas);
    for (const listener of this.#listeners.get(key) ?? []) listener(canvas);
  }

  /** Calls `listener` when the preview of `key` is ready. Returns a function that stops it. */
  subscribe(key: ThumbKey, listener: Listener): () => void {
    let set = this.#listeners.get(key);
    if (!set) this.#listeners.set(key, (set = new Set()));
    set.add(listener);
    return () => set.delete(listener);
  }

  /** Draws the preview of `key` once `element` comes near the screen. */
  watch(element: Element, key: ThumbKey): void {
    if (this.#canvases.has(key)) return;
    if (!this.#observer) {
      this.request(key);
      return;
    }
    this.#observed.set(element, key);
    this.#observer.observe(element);
  }

  unwatch(element: Element): void {
    if (!this.#observed.delete(element)) return;
    this.#observer?.unobserve(element);
  }

  request(key: ThumbKey): void {
    if (this.#canvases.has(key) || this.#queue.includes(key)) return;
    this.#queue.push(key);
    void this.#pump();
  }

  async #pump(): Promise<void> {
    if (this.#rendering) return;
    this.#rendering = true;
    while (this.#queue.length) {
      const key = this.#queue.shift() as ThumbKey;
      if (this.#canvases.has(key) || !this.#wanted(key)) continue;
      try {
        const canvas = await this.#draw(key);
        if (canvas) this.set(key, canvas);
      } catch {
        // The placeholder stays.
      }
    }
    this.#rendering = false;
  }
}
