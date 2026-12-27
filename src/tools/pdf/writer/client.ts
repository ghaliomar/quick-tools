import type { ImageOptions } from '../images';
import { ReloadNeeded } from '../lazy';
import type { FillRequest, FillResult } from '../sign/types';
import { WriterStopped } from './errors';
import type { WriterReply, WriterRequest } from './protocol';
import type {
  BuildItem,
  FormWriter,
  OpenFormResult,
  OpenResult,
  PageImage,
  PdfWriter,
} from './types';

// The page's side of the writer: the same interfaces as LibWriter and FormLibWriter, carried
// out in a worker.

/** A request without its id. */
type Body = {
  [K in WriterRequest['op']]: Omit<Extract<WriterRequest, { op: K }>, 'id'>;
}[WriterRequest['op']];

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };

export interface WriterClient extends PdfWriter {
  /**
   * True when the worker failed before it started and nothing was given to it, so a new
   * writer can take its place.
   */
  failedToStart(): boolean;
}

export interface FormWriterClient extends WriterClient, FormWriter {}

function connect(worker: Worker): FormWriterClient {
  const pending = new Map<number, Pending>();
  let next = 1;
  let started = false;
  let given = false;

  worker.addEventListener('message', (event: MessageEvent<WriterReply>) => {
    const reply = event.data;
    if ('ready' in reply) {
      started = true;
      return;
    }
    const waiting = pending.get(reply.id);
    if (!waiting) return;
    pending.delete(reply.id);
    if (reply.ok) waiting.resolve(reply.value);
    else waiting.reject(new Error(reply.error));
  });
  // Before the worker has started, an error means its script did not load, as after a new
  // deploy, and only a reload helps. After it, the worker stopped and its files are gone.
  let stopped: Error | null = null;
  worker.addEventListener('error', (event) => {
    event.preventDefault();
    stopped = started ? new WriterStopped(event.message) : new ReloadNeeded(event.message);
    for (const waiting of pending.values()) waiting.reject(stopped);
    pending.clear();
    worker.terminate();
  });

  const send = (body: Body, transfer: Transferable[] = []) => {
    if (stopped) throw stopped;
    const id = next++;
    worker.postMessage({ ...body, id }, transfer);
    return id;
  };
  const call = <T>(body: Body, transfer: Transferable[] = []) =>
    new Promise<T>((resolve, reject) => {
      if (stopped) return reject(stopped);
      const id = send(body, transfer);
      pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
    });

  return {
    failedToStart: () => !!stopped && !started && !given,
    open(source: number, bytes: Uint8Array) {
      const copy = bytes.slice();
      return call<OpenResult>({ op: 'open', source, bytes: copy }, [copy.buffer]);
    },
    close(source: number) {
      send({ op: 'close', source });
    },
    addImage(image: number, data: PageImage) {
      send({ op: 'addImage', image, data });
      given = true;
    },
    build(items: readonly BuildItem[], options: ImageOptions) {
      return call<Uint8Array<ArrayBuffer>>({ op: 'build', items, options });
    },
    openForm(source: number, bytes: Uint8Array) {
      const copy = bytes.slice();
      return call<OpenFormResult>({ op: 'openForm', source, bytes: copy }, [copy.buffer]);
    },
    fill(source: number, request: FillRequest) {
      return call<FillResult>({ op: 'fill', source, request });
    },
  };
}

/** The writer of Arrange pages. */
export function startWriter(): WriterClient {
  return connect(new Worker(new URL('./writer.worker.ts', import.meta.url), { type: 'module' }));
}

/** The writer of Fill & sign, which also reads and fills forms. */
export function startFormWriter(): FormWriterClient {
  return connect(new Worker(new URL('./sign.worker.ts', import.meta.url), { type: 'module' }));
}
