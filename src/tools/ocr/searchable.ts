import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  concatTransformationMatrix,
  decodePDFRawStream,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
} from '@cantoo/pdf-lib';
import { overlayMatrix, quarterTurn, visibleBox, type Turn } from './overlay';
import { rewriteRtl } from './rtl';

// Searchable PDFs, written with @cantoo/pdf-lib. Runs in a worker for the page
// (searchable.worker.ts) and directly in unit tests.

/** A recognized page of a PDF: its index and Tesseract's text-only page for it. */
export interface TextLayer {
  index: number;
  /** One-page PDF with the recognized text, invisible, from Tesseract (`pdfTextOnly`). */
  pdf: Uint8Array;
  /** Clockwise turn auto-rotate gave the shown page before recognition. */
  turn: Turn;
}

const PRODUCER = 'quick-tools OCR (Tesseract, @cantoo/pdf-lib)';

/** A page's /Rotate as pdf.js reads it: anything that is not a multiple of 90 counts as 0. */
function pageRotation(doc: PDFDocument, index: number): Turn {
  let r: unknown;
  try {
    r = doc.getPage(index).node.Rotate();
  } catch {
    r = undefined;
  }
  return r instanceof PDFNumber ? quarterTurn(r.asNumber()) : 0;
}

/** Bytes as a string of the same char codes, for content streams (which are ASCII here). */
function bytesToText(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return text;
}

function textToBytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff;
  return bytes;
}

/**
 * A PDF from Tesseract, with its right-to-left words rewritten in visual order (see rtl.ts) in
 * every page's content.
 */
async function loadTesseractPdf(bytes: Uint8Array): Promise<PDFDocument> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  for (const page of doc.getPages()) {
    const contents = page.node.get(PDFName.of('Contents'));
    const refs =
      contents instanceof PDFRef
        ? [contents]
        : contents instanceof PDFArray
          ? contents.asArray().filter((r): r is PDFRef => r instanceof PDFRef)
          : [];
    for (const ref of refs) {
      const stream = doc.context.lookup(ref);
      if (!(stream instanceof PDFRawStream)) continue;
      const text = bytesToText(decodePDFRawStream(stream).decode());
      const rewritten = rewriteRtl(text);
      if (rewritten !== text)
        doc.context.assign(ref, doc.context.flateStream(textToBytes(rewritten)));
    }
  }
  return doc;
}

/**
 * The PDFs Tesseract made from images (each image with its text under it) as one file, a page
 * per image, in order. Right-to-left words are written in visual order (see rtl.ts).
 */
export async function mergePdfs(pdfs: readonly Uint8Array[]): Promise<Uint8Array<ArrayBuffer>> {
  const out = await PDFDocument.create();
  for (const bytes of pdfs) {
    const doc = await loadTesseractPdf(bytes);
    for (const page of await out.copyPages(doc, doc.getPageIndices())) out.addPage(page);
  }
  out.setProducer(PRODUCER);
  out.setCreator('quick-tools OCR');
  return out.save();
}

/**
 * The original PDF with each layer's text drawn over its page, invisible. The pages' own
 * content is not changed; each recognized page gets one more content stream that draws the
 * text page as a form. Right-to-left words are written in visual order (see rtl.ts).
 */
export async function addTextLayers(
  original: Uint8Array,
  layers: readonly TextLayer[],
): Promise<Uint8Array<ArrayBuffer>> {
  const doc = await PDFDocument.load(original, { updateMetadata: false });
  for (const layer of layers) {
    const page = doc.getPage(layer.index);
    const [text] = await doc.embedPdf(await loadTesseractPdf(layer.pdf), [0]);
    if (!text) throw new Error(`No text page for page ${layer.index + 1}`);
    const box = visibleBox(page.getMediaBox(), page.getCropBox());
    const turn = quarterTurn(pageRotation(doc, layer.index) + layer.turn);
    const m = overlayMatrix({ width: text.width, height: text.height }, box, turn);
    // normalize() wraps the existing content in q and Q, so the text is placed in the page's
    // own coordinates even when its content leaves the graphics state changed.
    page.node.normalize();
    const name = page.node.newXObject('OCRText', text.ref);
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(...m),
      drawObject(name),
      popGraphicsState(),
    );
  }
  return doc.save();
}
