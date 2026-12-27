// An image worker: processes one file at a time, so decoding and encoding never hold up the page.

import { processJob } from './process';
import type { WorkerReply, WorkerRequest } from './protocol';

const post = (reply: WorkerReply, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(reply, transfer);

/** True for the errors browsers give when a codec's code or WASM file fails to load. */
function loadFailed(message: string): boolean {
  return /dynamically imported module|importing a module script failed|error loading dynamically|HTTP 404|failed to fetch|networkerror/i.test(
    message,
  );
}

self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const { id, ...job } = event.data;
  processJob(job).then(
    (result) => {
      const transfer: Transferable[] = [result.bytes.buffer];
      if (result.before) transfer.push(result.before.buffer);
      post({ id, ok: true, result }, transfer);
    },
    (e: unknown) => {
      const error = e instanceof Error ? e.message : String(e);
      post({ id, ok: false, error, reload: loadFailed(error) });
    },
  );
});

post({ ready: true });
