import type { WriterReply, WriterRequest } from './protocol';
import type { FormWriter, PdfWriter } from './types';

// The worker's side of the writer: requests from the page are carried out by `writer`, and the
// worker posts `ready` once it has started.

export function serve(writer: PdfWriter | FormWriter): void {
  const post = (reply: WriterReply, transfer: Transferable[] = []) =>
    (self as unknown as Worker).postMessage(reply, transfer);
  const forms = (): FormWriter => {
    if (!('fill' in writer)) throw new Error('This writer does not fill forms');
    return writer;
  };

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
        case 'openForm':
          post({ id: req.id, ok: true, value: await forms().openForm(req.source, req.bytes) });
          return;
        case 'fill': {
          const result = await forms().fill(req.source, req.request);
          post({ id: req.id, ok: true, value: result }, [result.bytes.buffer]);
          return;
        }
      }
    };
    run().catch((e: unknown) => {
      post({ id: req.id, ok: false, error: e instanceof Error ? e.message : String(e) });
    });
  });

  post({ ready: true });
}
