import { PDFDocument } from '@cantoo/pdf-lib';
import type { FillRequest, FillResult, FormInfo } from '../sign/types';
import { LibWriter } from './build';
import type { TextImage } from './form/appearance';
import { fillForm } from './form/fill';
import type { FontLoader } from './form/fonts';
import { drawPlacements } from './form/place';
import { fieldInfo, pageGeometry, readForm, xfaKind } from './form/read';
import { dropUnreachable, prepareSave } from './form/save';
import type { FormWriter, OpenFormResult } from './types';

// Fill & sign's writer: the Arrange writer plus reading a form and saving a filled, signed
// copy of the whole document (form, links and every page kept). It runs in its own worker
// (sign.worker.ts), so the Arrange page does not load the font code.

export interface FormWriterOptions {
  /** Noto Sans, for text the standard fonts cannot draw. */
  unicodeFont?: FontLoader;
  /** Draws text no font here can draw as a picture. */
  textImage?: TextImage;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class FormLibWriter extends LibWriter implements FormWriter {
  #bytes = new Map<number, Uint8Array>();
  #options: FormWriterOptions;

  constructor(options: FormWriterOptions = {}) {
    super();
    this.#options = options;
  }

  async openForm(source: number, bytes: Uint8Array): Promise<OpenFormResult> {
    try {
      const doc = await PDFDocument.load(bytes, { updateMetadata: false });
      const xfa = xfaKind(doc);
      const read = xfa === 'dynamic' ? null : readForm(doc);
      const form: FormInfo = {
        xfa,
        fields: read ? read.fields.map(fieldInfo) : [],
        notes: read?.notes ?? [],
        pages: doc.getPages().map(pageGeometry),
        // What saving will mean (signatures, Reader extensions).
        warnings: xfa === 'dynamic' ? [] : prepareSave(doc, bytes),
      };
      this.#bytes.set(source, bytes);
      return { ok: true, pageCount: doc.getPageCount(), form };
    } catch (e) {
      const text = message(e);
      return {
        ok: false,
        reason: /encrypted/i.test(text) ? 'encrypted' : 'damaged',
        message: text,
      };
    }
  }

  override close(source: number): void {
    this.#bytes.delete(source);
    super.close(source);
  }

  async fill(source: number, request: FillRequest): Promise<FillResult> {
    const bytes = this.#bytes.get(source);
    if (!bytes) throw new Error(`Unknown file ${source}`);
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    let warnings = prepareSave(doc, bytes);
    const opts = {
      unicodeFont: this.#options.unicodeFont,
      textImage: this.#options.textImage,
      subset: request.flatten,
    };
    warnings = warnings.concat(
      await fillForm(doc, request.values, { ...opts, flatten: request.flatten }),
    );
    // Placed items are drawn into the page, so their fonts can be subsets.
    warnings = warnings.concat(
      await drawPlacements(doc, request.placements, { ...opts, subset: true }),
    );
    // Should the clean-up fail, the page says that old data may remain.
    try {
      dropUnreachable(doc);
    } catch (e) {
      warnings.push(
        `Leftover data from the original file could not be cleaned out (${message(e)}), so old field values or removed parts may still be in the saved PDF.`,
      );
    }
    const out = await doc.save({ updateFieldAppearances: false });
    return { bytes: out as Uint8Array<ArrayBuffer>, warnings };
  }
}
