import { ReloadNeeded } from '../../shared/lazy';
import type { SearchableReply, SearchableRequest } from './protocol';
import type { TextLayer } from './searchable';

// The page's side of the searchable PDF worker. A worker starts for each file and stops when
// it is done, so it holds no memory between saves.

/** The worker stopped after it had started. */
export class WriterStopped extends Error {
  constructor(cause?: unknown) {
    super('The PDF writer stopped; reload the page.', { cause });
    this.name = 'WriterStopped';
  }
}

type Body =
  | Omit<Extract<SearchableRequest, { op: 'merge' }>, 'id'>
  | Omit<Extract<SearchableRequest, { op: 'layers' }>, 'id'>;

function write(body: Body, transfer: Transferable[]): Promise<Uint8Array<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./searchable.worker.ts', import.meta.url), {
      type: 'module',
    });
    let started = false;
    const done = () => worker.terminate();
    worker.addEventListener('message', (event: MessageEvent<SearchableReply>) => {
      const reply = event.data;
      if ('ready' in reply) {
        started = true;
        return;
      }
      done();
      if (reply.ok) resolve(reply.bytes);
      else reject(new Error(reply.error));
    });
    // An error before the worker started means its script did not load, as after a new deploy.
    worker.addEventListener('error', (event) => {
      event.preventDefault();
      done();
      reject(started ? new WriterStopped(event.message) : new ReloadNeeded(event.message));
    });
    worker.postMessage({ ...body, id: 1 }, transfer);
  });
}

/** Tesseract's image PDFs as one file. */
export function mergePdfs(pdfs: Uint8Array[]): Promise<Uint8Array<ArrayBuffer>> {
  const copies = pdfs.map((p) => p.slice());
  return write(
    { op: 'merge', pdfs: copies },
    copies.map((c) => c.buffer),
  );
}

/** The original PDF with the recognized text over its pages. */
export function addTextLayers(
  original: Uint8Array,
  layers: TextLayer[],
): Promise<Uint8Array<ArrayBuffer>> {
  const copy = original.slice();
  const copies = layers.map((l) => ({ ...l, pdf: l.pdf.slice() }));
  return write({ op: 'layers', original: copy, layers: copies }, [
    copy.buffer,
    ...copies.map((l) => l.pdf.buffer),
  ]);
}
