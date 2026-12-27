import type { SearchableReply, SearchableRequest } from './protocol';
import { addTextLayers, mergePdfs } from './searchable';

// Writes searchable PDFs off the page's thread, so long documents do not hold up the page.

const post = (reply: SearchableReply, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(reply, transfer);

self.addEventListener('message', (event: MessageEvent<SearchableRequest>) => {
  const req = event.data;
  const run = () =>
    req.op === 'merge' ? mergePdfs(req.pdfs) : addTextLayers(req.original, req.layers);
  run().then(
    (bytes) => post({ id: req.id, ok: true, bytes }, [bytes.buffer]),
    (e: unknown) =>
      post({ id: req.id, ok: false, error: e instanceof Error ? e.message : String(e) }),
  );
});

post({ ready: true });
