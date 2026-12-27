import { LibWriter } from './build';
import type { WriterReply, WriterRequest } from './protocol';

// The PDF writer's worker: it keeps the open files and builds new ones, so large files do not
// hold up the page.

const writer = new LibWriter();
const post = (reply: WriterReply, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(reply, transfer);

self.addEventListener('message', (event: MessageEvent<WriterRequest>) => {
  const req = event.data;
  const run = async (): Promise<void> => {
    switch (req.op) {
      case 'open':
        post({ id: req.id, ok: true, value: await writer.open(req.source, req.bytes) });
        return;
      case 'close':
        writer.close(req.source);
        return;
      case 'addImage':
        writer.addImage(req.image, req.data);
        return;
      case 'build': {
        const bytes = await writer.build(req.items, req.options);
        post({ id: req.id, ok: true, value: bytes }, [bytes.buffer]);
        return;
      }
    }
  };
  run().catch((e: unknown) => {
    post({ id: req.id, ok: false, error: e instanceof Error ? e.message : String(e) });
  });
});

post({ ready: true });
