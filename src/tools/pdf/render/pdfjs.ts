import * as pdfjs from 'pdfjs-dist';
import rendererSrc from 'pdfjs-dist/build/pdf.renderer.min.mjs?url';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// pdf.js from npm. It reads files in its own module worker, and draws pages in a second one
// (the renderer worker, on an OffscreenCanvas), so neither parsing nor drawing runs on the
// page's thread. Where OffscreenCanvas is missing, pdf.js draws on the page's thread instead.
pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
pdfjs.GlobalWorkerOptions.rendererSrc = rendererSrc;

export type PdfDoc = pdfjs.PDFDocumentProxy;

/** Opens a PDF for display. pdf.js takes over the buffer it is given, so it gets a copy. */
export function openForDisplay(bytes: Uint8Array): Promise<PdfDoc> {
  return pdfjs.getDocument({ data: bytes.slice() }).promise;
}

/** True when the file needs a password to open. */
export async function needsPassword(bytes: Uint8Array): Promise<boolean> {
  const task = pdfjs.getDocument({ data: bytes.slice() });
  try {
    await task.promise;
    return false;
  } catch (e) {
    return e instanceof Error && e.name === 'PasswordException';
  } finally {
    void task.destroy();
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
