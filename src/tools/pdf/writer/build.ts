import { PDFDocument, PDFNumber, degrees, type PDFImage, type PDFPage } from '@cantoo/pdf-lib';
import { placeImage, type ImageOptions } from '../images';
import { stripPageReferences } from './strip';
import type { BuildItem, OpenResult, PageImage, PdfWriter } from './types';

// The PDF writer on @cantoo/pdf-lib. It runs in a worker (writer.worker.ts) for the page,
// and directly in unit tests.

/** A page's /Rotate as pdf.js reads it: anything that is not a multiple of 90 counts as 0. */
function baseRotation(page: PDFPage): number {
  let r: unknown;
  try {
    r = page.node.Rotate();
  } catch {
    r = undefined;
  }
  const a = r instanceof PDFNumber ? r.asNumber() : 0;
  if (!Number.isInteger(a) || a % 90) return 0;
  return ((a % 360) + 360) % 360;
}

const turn = (a: number) => ((a % 360) + 360) % 360;

export class LibWriter implements PdfWriter {
  #sources = new Map<number, PDFDocument>();
  #images = new Map<number, PageImage>();

  async open(source: number, bytes: Uint8Array): Promise<OpenResult> {
    try {
      const doc = await PDFDocument.load(bytes, { updateMetadata: false });
      this.#sources.set(source, doc);
      return { ok: true, pageCount: doc.getPageCount() };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return { ok: false, reason: /encrypted/i.test(message) ? 'encrypted' : 'damaged', message };
    }
  }

  close(source: number): void {
    this.#sources.delete(source);
  }

  addImage(image: number, data: PageImage): void {
    this.#images.set(image, data);
  }

  async build(
    items: readonly BuildItem[],
    options: ImageOptions,
  ): Promise<Uint8Array<ArrayBuffer>> {
    const out = await PDFDocument.create();
    // Pages from one document are copied in one call, so they share fonts and images.
    const bySource = new Map<number, number[]>();
    for (const item of items) {
      if (!('source' in item)) continue;
      const list = bySource.get(item.source) ?? [];
      list.push(item.index);
      bySource.set(item.source, list);
    }
    const copied = new Map<string, PDFPage>();
    for (const [source, indices] of bySource) {
      const doc = this.#sources.get(source);
      if (!doc) throw new Error(`Unknown file ${source}`);
      stripPageReferences(doc);
      const pages = await out.copyPages(doc, indices);
      indices.forEach((index, k) => {
        const page = pages[k];
        if (page) copied.set(`${source}:${index}`, page);
      });
    }
    const embedded = new Map<number, PDFImage>();
    for (const item of items) {
      if ('source' in item) {
        const copy = copied.get(`${item.source}:${item.index}`);
        if (!copy) throw new Error(`Page ${item.index + 1} of file ${item.source} was not copied`);
        const page = out.addPage(copy);
        page.setRotation(degrees(turn(baseRotation(page) + item.rotation)));
        continue;
      }
      const image = this.#images.get(item.image);
      if (!image) throw new Error(`Unknown image ${item.image}`);
      let img = embedded.get(item.image);
      if (!img) {
        // The JPEG reader ignores byteOffset, so it gets bytes that start at offset 0.
        const data = image.bytes.byteOffset ? image.bytes.slice() : image.bytes;
        img = image.type === 'png' ? await out.embedPng(data) : await out.embedJpg(data);
        embedded.set(item.image, img);
      }
      const { page: size, box } = placeImage(image.width, image.height, options);
      const page = out.addPage(size);
      page.drawImage(img, { x: box[0], y: box[1], width: box[2], height: box[3] });
      if (item.rotation) page.setRotation(degrees(turn(item.rotation)));
    }
    out.setProducer('quick-tools PDF Toolkit (@cantoo/pdf-lib)');
    out.setCreator('quick-tools PDF Toolkit');
    return out.save();
  }
}
