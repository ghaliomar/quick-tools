import { createWorker, OEM, type Worker as TessWorker } from 'tesseract.js';
import lstmCore from 'tesseract.js-core/tesseract-core-lstm.js?url';
import lstmWasm from 'tesseract.js-core/tesseract-core-lstm.wasm?url';
import relaxedCore from 'tesseract.js-core/tesseract-core-relaxedsimd-lstm.js?url';
import relaxedWasm from 'tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm?url';
import simdCore from 'tesseract.js-core/tesseract-core-simd-lstm.js?url';
import simdWasm from 'tesseract.js-core/tesseract-core-simd-lstm.wasm?url';
import workerScript from 'tesseract.js/dist/worker.min.js?url';
import { relaxedSimd, simd } from 'wasm-feature-detect';
import { LANG_DIR, langString, type LangCode } from './langs';

// Tesseract through tesseract.js, run in a web worker. By default tesseract.js loads its
// worker, the WebAssembly core and the language data from a CDN; here every one of them comes
// from the site: the worker and core as build assets, the language data from ocr/lang/.
//
// The core's loader looks for its .wasm file next to the worker script, which is not where
// the build puts it. So the worker is started from a small script that loads the core first
// and tells it where its .wasm file is; tesseract.js then uses that core as it is. The same
// script sends Tesseract's notes on stderr (such as "Estimating resolution as 440") to
// console.debug instead of console.error; failures still reach the page as rejected jobs.

/** A recognized word, with its box in pixels of the image Tesseract read. */
export interface Word {
  text: string;
  confidence: number;
  box: { x0: number; y0: number; x1: number; y1: number };
}

export interface Recognized {
  text: string;
  /** Mean confidence of the words, 0 to 100. */
  confidence: number;
  words: Word[];
  /** Tesseract's PDF of the page, when asked for. */
  pdf: Uint8Array | null;
}

/** What PDF Tesseract writes: none, the image with its text, or the text alone. */
export type PdfOutput = 'none' | 'image' | 'text';

export interface LoadStatus {
  /** Tesseract's step, such as "loading language traineddata". */
  status: string;
  progress: number;
}

const absolute = (url: string) => new URL(url, location.href).href;

/** The fastest core build this browser runs. Only the LSTM builds ship. */
async function coreFiles(): Promise<{ core: string; wasm: string }> {
  if (await relaxedSimd()) return { core: relaxedCore, wasm: relaxedWasm };
  if (await simd()) return { core: simdCore, wasm: simdWasm };
  return { core: lstmCore, wasm: lstmWasm };
}

let starter: Promise<{ script: string; core: string }> | null = null;

/** The script each worker starts from, as a blob URL, and the core it loads. */
function workerStarter(): Promise<{ script: string; core: string }> {
  return (starter ??= coreFiles().then(({ core, wasm }) => {
    const source = [
      `importScripts(${JSON.stringify(absolute(core))});`,
      'var loadCore = self.TesseractCore;',
      'self.TesseractCore = function (options) {',
      '  options = options || {};',
      `  options.locateFile = function (file) { return /\\.wasm$/.test(file) ? ${JSON.stringify(absolute(wasm))} : file; };`,
      '  options.printErr = function (text) { console.debug(text); };',
      '  return loadCore(options);',
      '};',
      `importScripts(${JSON.stringify(absolute(workerScript))});`,
    ].join('\n');
    const script = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    return { script, core: absolute(core) };
  }));
}

interface Block {
  paragraphs?: {
    lines?: { words?: { text: string; confidence: number; bbox: Word['box'] }[] }[];
  }[];
}

function wordsOf(blocks: unknown): Word[] {
  const words: Word[] = [];
  for (const block of (blocks as Block[] | null) ?? [])
    for (const p of block.paragraphs ?? [])
      for (const line of p.lines ?? [])
        for (const w of line.words ?? [])
          if (w.text.trim())
            words.push({ text: w.text, confidence: w.confidence, box: { ...w.bbox } });
  return words;
}

/** One Tesseract worker with its languages loaded. */
export class OcrWorker {
  #worker: TessWorker;
  #langs: string;
  #params = '';

  private constructor(worker: TessWorker, langs: string) {
    this.#worker = worker;
    this.#langs = langs;
  }

  /**
   * Starts a worker and loads the languages. `onStatus` hears its progress messages: the
   * loading steps, then "recognizing text" for each page.
   */
  static async start(
    langs: readonly LangCode[],
    onStatus: (s: LoadStatus) => void,
  ): Promise<OcrWorker> {
    const { script, core } = await workerStarter();
    const code = langString(langs);
    const worker = await createWorker(code, OEM.LSTM_ONLY, {
      workerPath: script,
      workerBlobURL: false,
      corePath: core,
      langPath: absolute(import.meta.env.BASE_URL + LANG_DIR),
      cachePath: 'quick-tools-ocr/4.0.0_best_int',
      gzip: true,
      logger: (m) => onStatus(m),
      // Failed jobs reject their promises; without a handler tesseract.js also throws.
      errorHandler: () => undefined,
    });
    return new OcrWorker(worker, code);
  }

  /** Loads other languages when they differ from the ones loaded. */
  async useLangs(langs: readonly LangCode[]): Promise<void> {
    const code = langString(langs);
    if (code === this.#langs) return;
    await this.#worker.reinitialize(code, OEM.LSTM_ONLY);
    this.#langs = code;
    this.#params = '';
  }

  async #setParams(psm: string, dpi: number | null): Promise<void> {
    const key = `${psm}:${dpi ?? 0}`;
    if (key === this.#params) return;
    await this.#worker.setParameters({
      tessedit_pageseg_mode: psm as never,
      user_defined_dpi: String(Math.round(dpi ?? 0)),
    });
    this.#params = key;
  }

  /**
   * Recognizes an image (PNG or JPEG). `dpi` is the image's resolution when known, as for PDF
   * pages; it sets the page size of the PDF output.
   */
  async recognize(
    image: Blob,
    psm: string,
    dpi: number | null,
    pdf: PdfOutput,
  ): Promise<Recognized> {
    await this.#setParams(psm, dpi);
    const { data } = await this.#worker.recognize(
      image,
      { pdfTitle: '', pdfTextOnly: pdf === 'text' },
      { text: true, blocks: true, pdf: pdf !== 'none', hocr: false, tsv: false },
    );
    return {
      text: data.text ?? '',
      confidence: data.confidence ?? 0,
      words: wordsOf(data.blocks),
      pdf: data.pdf ? new Uint8Array(data.pdf) : null,
    };
  }

  /** Mean confidence of the words in an image, for comparing orientations. */
  async score(image: Blob, psm: string): Promise<number> {
    await this.#setParams(psm, null);
    const { data } = await this.#worker.recognize(image, {}, { text: true, blocks: false });
    return data.text?.trim() ? (data.confidence ?? 0) : 0;
  }

  /** Stops the worker at once, also in the middle of a page. */
  terminate(): void {
    void this.#worker.terminate().catch(() => undefined);
  }
}
