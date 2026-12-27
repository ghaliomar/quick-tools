import * as pdfjs from 'pdfjs-dist';
import rendererSrc from 'pdfjs-dist/build/pdf.renderer.min.mjs?url';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// pdf.js from npm. It reads files in its module worker, and draws pages in a renderer worker
// (on an OffscreenCanvas), so neither parsing nor drawing runs on the page's thread. Where
// OffscreenCanvas is missing, pdf.js draws on the page's thread instead.
//
// Every document shares one pdf.js worker. pdf.js starts a renderer worker for each open
// document, so only a few documents stay open for drawing (DisplayDocs below); the others are
// opened again from their bytes when their pages need previews.
pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
pdfjs.GlobalWorkerOptions.rendererSrc = rendererSrc;

export type PdfDoc = pdfjs.PDFDocumentProxy;

let shared: pdfjs.PDFWorker | null = null;
const worker = () => (shared ??= new pdfjs.PDFWorker());

/** Opens a PDF for display. pdf.js takes over the buffer it is given, so it gets a copy. */
function open(bytes: Uint8Array): pdfjs.PDFDocumentLoadingTask {
  return pdfjs.getDocument({ data: bytes.slice(), worker: worker() });
}

/** True when the file needs a password to open. */
export async function needsPassword(bytes: Uint8Array): Promise<boolean> {
  const task = open(bytes);
  try {
    await task.promise;
    return false;
  } catch (e) {
    return e instanceof Error && e.name === 'PasswordException';
  } finally {
    void task.destroy();
  }
}

/** Documents open for drawing previews: at most this many, unless more are drawing. */
export const OPEN_LIMIT = 3;

/** The files added as PDFs, with a few of them open in pdf.js at a time. */
export class DisplayDocs {
  #bytes = new Map<number, Uint8Array>();
  /** Open documents, least recently used first. */
  #open = new Map<number, Promise<PdfDoc>>();
  #busy = new Map<number, number>();

  /** Opens a file and keeps its bytes as `id`. Returns its page count. */
  async add(id: number, bytes: Uint8Array): Promise<number> {
    const doc = await this.#get(id, bytes);
    this.#bytes.set(id, bytes);
    return doc.numPages;
  }

  /** Forgets a file. */
  remove(id: number): void {
    this.#bytes.delete(id);
    this.#close(id);
  }

  /** Runs `use` with the open document `id`, opening it again if it was closed. */
  async with<T>(id: number, use: (doc: PdfDoc) => Promise<T>): Promise<T | null> {
    const bytes = this.#bytes.get(id);
    if (!bytes) return null;
    this.#busy.set(id, (this.#busy.get(id) ?? 0) + 1);
    try {
      return await use(await this.#get(id, bytes));
    } finally {
      const n = (this.#busy.get(id) ?? 1) - 1;
      if (n) this.#busy.set(id, n);
      else this.#busy.delete(id);
      this.#trim();
    }
  }

  #get(id: number, bytes: Uint8Array): Promise<PdfDoc> {
    let doc = this.#open.get(id);
    if (doc) this.#open.delete(id);
    else {
      doc = open(bytes).promise;
      doc.catch(() => this.#open.delete(id));
    }
    this.#open.set(id, doc);
    this.#trim();
    return doc;
  }

  #close(id: number): void {
    const doc = this.#open.get(id);
    if (!doc) return;
    this.#open.delete(id);
    doc.then((d) => d.loadingTask.destroy()).catch(() => undefined);
  }

  /** Closes the least recently used documents that are not drawing, down to the limit. */
  #trim(): void {
    for (const id of [...this.#open.keys()]) {
      if (this.#open.size <= OPEN_LIMIT) return;
      if (!this.#busy.has(id)) this.#close(id);
    }
  }
}

/**
 * Draws page `index` (from 0) to fit in a `size` by `size` CSS pixel box, at up to twice the
 * screen's pixel density.
 */
export async function renderThumbnail(
  doc: PdfDoc,
  index: number,
  size: number,
): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(index + 1);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(size / base.width, size / base.height);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const viewport = page.getViewport({ scale: scale * dpr });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  canvas.style.width = `${Math.round(base.width * scale)}px`;
  canvas.style.height = `${Math.round(base.height * scale)}px`;
  await page.render({ canvas, viewport }).promise;
  page.cleanup();
  return canvas;
}

/** A page drawn for Fill & sign, which can be cancelled while it draws. */
export interface PageDrawing {
  canvas: HTMLCanvasElement;
  done: Promise<void>;
  cancel(): void;
}

/**
 * Draws page `index` (from 0) at `scale` CSS pixels per point, at up to twice the screen's
 * pixel density and at most `maxPixels` pixels. Form widgets are left out: Fill & sign shows
 * live inputs in their place.
 */
export async function drawPage(
  doc: PdfDoc,
  index: number,
  scale: number,
  maxPixels: number,
): Promise<PageDrawing> {
  const page = await doc.getPage(index + 1);
  const base = page.getViewport({ scale: 1 });
  let px = scale * Math.min(window.devicePixelRatio || 1, 2);
  const area = base.width * base.height * px * px;
  if (area > maxPixels) px *= Math.sqrt(maxPixels / area);
  const viewport = page.getViewport({ scale: px });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const task = page.render({
    canvas,
    viewport,
    annotationMode: pdfjs.AnnotationMode.ENABLE_FORMS,
  });
  return { canvas, done: task.promise, cancel: () => task.cancel() };
}
