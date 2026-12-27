import { needsReload } from '../../shared/lazy';
import type { PdfDoc } from '../../shared/pdfjs';
import { OcrWorker, type LoadStatus, type PdfOutput, type Recognized, type Word } from './engine';
import { langNames, languages, megabytes, type LangCode } from './langs';
import type { Turn } from './overlay';
import {
  canvasBlob,
  decodeImage,
  imageSize,
  drawImage,
  drawPdfPage,
  existingText,
  shrinkCanvas,
  turnCanvas,
} from './render';
import { MAX_IMAGE_PIXELS, MIN_EXISTING_TEXT } from './pages';
import { psmFor, type OcrSettings } from './settings';
import { tidyText } from './text';

// A recognition run: page images are drawn one at a time on the page's thread and recognized
// by up to two Tesseract workers. Cancel stops the workers at once.

/** What was opened: one PDF, or one or more images. */
export type Source =
  | { kind: 'pdf'; name: string; bytes: Uint8Array; doc: PdfDoc; pageCount: number }
  | { kind: 'images'; files: File[] };

export interface PageResult {
  /** "Page 3", or the image's file name. */
  label: string;
  /** The PDF page or image, from 0. */
  index: number;
  text: string;
  /** Mean confidence, 0 to 100, or null when the page was not recognized. */
  confidence: number | null;
  words: Word[];
  /** A small copy of the image Tesseract read, and that image's size in pixels. */
  preview: { url: string; width: number; height: number } | null;
  /** Tesseract's PDF of the page: the image with its text, or for a PDF page the text alone. */
  pdf: Uint8Array | null;
  /** Clockwise turn auto-rotate gave the page before recognition. */
  turn: Turn;
  /** Why the page was not recognized, or null. */
  note: string | null;
}

export interface RunEvents {
  /** The busy line: loading steps, then "Page 3 of 12". */
  status: (text: string) => void;
  /** Share of the run done, 0 to 1. */
  progress: (fraction: number) => void;
  /** A page is done; `position` is its place in the run. */
  page: (result: PageResult, position: number) => void;
}

/** The run was cancelled. */
export class Cancelled extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'Cancelled';
  }
}

/** Below this mean confidence, auto-rotate tries the page turned. */
const WEAK = 60;
/** A turn must score this much better than the page as it is. */
const TURN_GAIN = 15;
/** Longer side of the images that auto-rotate compares, and of the previews. */
const TRY_SIDE = 1200;
const PREVIEW_SIDE = 1600;
/**
 * With the automatic layout, a page with fewer words than this is read again as a single
 * block: on a page turned a few degrees, the automatic layout can lose most lines and still
 * report a high confidence.
 */
const FEW_WORDS = 150;
/** The single block result is kept when it reads this much more text. */
const BLOCK_GAIN = 1.1;
/** Workers end this long after a run, so their memory (several hundred MB) is given back. */
const IDLE_MS = 30_000;

/** Characters in words read with at least 50% confidence: how much a result read. */
function readAmount(r: Recognized): number {
  return r.words.reduce((n, w) => n + (w.confidence >= 50 ? [...w.text].length : 0), 0);
}

function workerCount(pages: number): number {
  const cores = navigator.hardwareConcurrency || 1;
  return Math.max(1, Math.min(pages, cores >= 4 ? 2 : 1));
}

function loadingText(status: string, langs: readonly LangCode[]): string {
  if (status === 'loading language traineddata') {
    const bytes = languages
      .filter((l) => langs.includes(l.code))
      .reduce((sum, l) => sum + l.bytes, 0);
    return `Loading ${langNames(langs)} (${megabytes(bytes)})…`;
  }
  return 'Loading the OCR engine…';
}

interface Slot {
  id: number;
  worker: Promise<OcrWorker>;
}

export class Runner {
  #slots: Slot[] = [];
  #nextId = 1;
  /** Hears every worker's progress messages during a run. */
  #onStatus: ((s: LoadStatus, id: number) => void) | null = null;
  #idle: ReturnType<typeof setTimeout> | undefined;

  /** Starts the first worker ahead of a run, so its files load while settings are chosen. */
  prewarm(langs: readonly LangCode[]): void {
    this.#stopLater();
    if (!this.#slots.length) this.#add(langs);
  }

  /** Ends the workers after IDLE_MS unless a run or prewarm comes first. */
  #stopLater(): void {
    clearTimeout(this.#idle);
    this.#idle = setTimeout(() => this.stop(), IDLE_MS);
  }

  #add(langs: readonly LangCode[]): void {
    const id = this.#nextId++;
    const worker = OcrWorker.start(langs, (s) => this.#onStatus?.(s, id));
    const slot = { id, worker };
    // A worker that failed to start is dropped, so the next run starts a new one.
    worker.catch(() => {
      this.#slots = this.#slots.filter((x) => x !== slot);
    });
    this.#slots.push(slot);
  }

  /** Stops every worker. The next run starts new ones. */
  stop(): void {
    clearTimeout(this.#idle);
    for (const slot of this.#slots)
      void slot.worker.then((w) => w.terminate()).catch(() => undefined);
    this.#slots = [];
  }

  /** Recognizes `positions` (PDF pages or images, from 0) of `source`. */
  async run(
    source: Source,
    positions: readonly number[],
    settings: OcrSettings,
    events: RunEvents,
    signal: AbortSignal,
  ): Promise<void> {
    clearTimeout(this.#idle);
    const cancelled = new Promise<never>((_, reject) => {
      if (signal.aborted) reject(new Cancelled());
      signal.addEventListener('abort', () => reject(new Cancelled()), { once: true });
    });
    cancelled.catch(() => undefined);
    const guard = <T>(p: Promise<T>): Promise<T> => Promise.race([p, cancelled]);

    const total = positions.length;
    const langs = settings.langs;
    const psm = psmFor(settings.layout);
    let done = 0;
    let next = 0;
    let loading = true;
    /** Progress of the page each worker is on, by worker id. */
    const inFlight = new Map<number, number>();
    const report = () => {
      let sum = done;
      for (const p of inFlight.values()) sum += p;
      events.progress(total ? Math.min(1, sum / total) : 1);
      if (!loading) events.status(`Page ${Math.min(done + 1, total)} of ${total}`);
    };
    this.#onStatus = (s, id) => {
      if (signal.aborted) return;
      if (loading) events.status(loadingText(s.status, langs));
      else if (s.status === 'recognizing text' && inFlight.has(id)) {
        inFlight.set(id, s.progress);
        report();
      }
    };

    try {
      // The prewarmed worker (with other languages loaded if they changed), plus a second one
      // for longer runs.
      events.status(loadingText('', langs));
      while (this.#slots.length < workerCount(total)) this.#add(langs);
      const slots = this.#slots.slice(0, workerCount(total));
      const workers = await guard(
        Promise.all(
          slots.map(async (slot) => {
            const worker = await slot.worker;
            await worker.useLangs(langs);
            return { id: slot.id, worker };
          }),
        ),
      );
      loading = false;
      report();

      // PDF pages are drawn one at a time: each page image takes tens of megabytes.
      let drawing: Promise<unknown> = Promise.resolve();
      const serial = <T>(task: () => Promise<T>): Promise<T> => {
        const result = drawing.then(task);
        drawing = result.catch(() => undefined);
        return result;
      };

      const recognize = async (
        worker: OcrWorker,
        id: number,
        label: string,
        index: number,
        canvas: HTMLCanvasElement,
        dpi: number | null,
        type: 'image/png' | 'image/jpeg',
        pdf: PdfOutput,
      ): Promise<PageResult> => {
        inFlight.set(id, 0);
        let usePsm = psm;
        const read = async (image: HTMLCanvasElement) => {
          const blob = await canvasBlob(image, type);
          let r = await guard(worker.recognize(blob, usePsm, dpi, pdf));
          if (settings.layout === 'auto' && usePsm === psm && r.words.length < FEW_WORDS) {
            inFlight.set(id, 0);
            const block = await guard(worker.recognize(blob, '6', dpi, pdf));
            if (readAmount(block) > readAmount(r) * BLOCK_GAIN) {
              r = block;
              usePsm = '6';
            }
          }
          return r;
        };
        let result = await read(canvas);
        let turn: Turn = 0;
        let seen = canvas;
        if (settings.autoRotate && result.confidence < WEAK) {
          turn = await guard(bestTurn(worker, canvas, usePsm));
          if (turn) {
            seen = turnCanvas(canvas, turn);
            inFlight.set(id, 0);
            result = await read(seen);
          }
        }
        const text = tidyText(result.text);
        const small = shrinkCanvas(seen, PREVIEW_SIDE);
        const preview = {
          url: URL.createObjectURL(await canvasBlob(small, 'image/jpeg')),
          width: seen.width,
          height: seen.height,
        };
        return {
          label,
          index,
          text,
          confidence: Math.round(result.confidence),
          words: result.words,
          preview,
          pdf: result.pdf,
          turn,
          note: text ? null : 'No text was found on this page.',
        };
      };

      const one = async (worker: OcrWorker, id: number, index: number): Promise<PageResult> => {
        if (source.kind === 'pdf') {
          const label = `Page ${index + 1}`;
          if (settings.skipText) {
            const text = await guard(existingText(source.doc, index));
            if (text.replace(/\s+/g, '').length >= MIN_EXISTING_TEXT)
              return {
                ...empty(label, index),
                text: tidyText(text),
                note: 'This page already has text, so it was not recognized. Its text comes from the PDF.',
              };
          }
          const { canvas, dpi } = await guard(serial(() => drawPdfPage(source.doc, index)));
          return recognize(worker, id, label, index, canvas, dpi, 'image/png', 'text');
        }
        const file = source.files[index] as File;
        const size = await guard(imageSize(file));
        if (size && size.width * size.height > MAX_IMAGE_PIXELS)
          return {
            ...empty(file.name, index),
            note: `This image is ${size.width} × ${size.height} pixels, more than the ${MAX_IMAGE_PIXELS / 1_000_000} million this page opens. Scale it down first.`,
          };
        const image = await guard(decodeImage(file));
        if (!image)
          return { ...empty(file.name, index), note: 'This file could not be read as an image.' };
        const canvas = drawImage(image);
        image.close();
        // JPEG photos stay JPEG, so Tesseract's PDF keeps them at about their size.
        const jpeg = /jpe?g/i.test(file.type) || /\.jpe?g$/i.test(file.name);
        return recognize(
          worker,
          id,
          file.name,
          index,
          canvas,
          null,
          jpeg ? 'image/jpeg' : 'image/png',
          'image',
        );
      };

      await guard(
        Promise.all(
          workers.map(async ({ worker, id }) => {
            while (next < total) {
              const position = next++;
              const index = positions[position] ?? 0;
              let result: PageResult;
              try {
                result = await one(worker, id, index);
              } catch (e) {
                if (e instanceof Cancelled || needsReload(e)) throw e;
                const label =
                  source.kind === 'pdf' ? `Page ${index + 1}` : (source.files[index]?.name ?? '');
                result = {
                  ...empty(label, index),
                  note: `This page could not be recognized (${e instanceof Error ? e.message : String(e)}).`,
                };
              }
              inFlight.delete(id);
              done++;
              events.page(result, position);
              report();
            }
          }),
        ),
      );
    } finally {
      this.#onStatus = null;
      this.#stopLater();
    }
  }
}

function empty(label: string, index: number): PageResult {
  return {
    label,
    index,
    text: '',
    confidence: null,
    words: [],
    preview: null,
    pdf: null,
    turn: 0,
    note: null,
  };
}

/**
 * The quarter turn that makes a page read best, found by recognizing a small copy of it in each
 * orientation. 0 unless a turn scores clearly better.
 */
async function bestTurn(worker: OcrWorker, canvas: HTMLCanvasElement, psm: string): Promise<Turn> {
  const small = shrinkCanvas(canvas, TRY_SIDE);
  const scores = new Map<Turn, number>();
  for (const turn of [0, 90, 180, 270] as const)
    scores.set(
      turn,
      await worker.score(await canvasBlob(turnCanvas(small, turn), 'image/png'), psm),
    );
  let best: Turn = 0;
  for (const [turn, score] of scores) if (score > (scores.get(best) ?? 0)) best = turn;
  return best && (scores.get(best) ?? 0) >= (scores.get(0) ?? 0) + TURN_GAIN ? best : 0;
}
