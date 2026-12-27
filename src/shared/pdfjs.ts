import * as pdfjs from 'pdfjs-dist';
import rendererSrc from 'pdfjs-dist/build/pdf.renderer.min.mjs?url';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// pdf.js from npm, set up once for every tool that uses it. It reads files in its module
// worker, and draws pages in a renderer worker (on an OffscreenCanvas) when given a canvas, so
// neither parsing nor drawing runs on the page's thread. Where OffscreenCanvas is missing,
// pdf.js draws on the page's thread instead.
//
// Every document shares one pdf.js worker. pdf.js starts a renderer worker for each open
// document.
pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
pdfjs.GlobalWorkerOptions.rendererSrc = rendererSrc;

export type PdfDoc = pdfjs.PDFDocumentProxy;

let shared: pdfjs.PDFWorker | null = null;
const worker = () => (shared ??= new pdfjs.PDFWorker());

/** Opens a PDF. pdf.js takes over the buffer it is given, so it gets a copy. */
export function openPdf(bytes: Uint8Array): pdfjs.PDFDocumentLoadingTask {
  return pdfjs.getDocument({ data: bytes.slice(), worker: worker() });
}

/** True when the file needs a password to open. */
export async function needsPassword(bytes: Uint8Array): Promise<boolean> {
  const task = openPdf(bytes);
  try {
    await task.promise;
    return false;
  } catch (e) {
    return e instanceof Error && e.name === 'PasswordException';
  } finally {
    void task.destroy();
  }
}
