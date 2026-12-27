// Code that loads on first use, such as pdf.js and the PDF writer. After a new version of the
// site is deployed, the chunks an open page asks for may no longer exist, and only a reload helps.

export const RELOAD_MESSAGE = 'The page was updated; reload it to continue.';

/** A failure that only reloading the page can fix. */
export class ReloadNeeded extends Error {
  constructor(cause?: unknown) {
    super(RELOAD_MESSAGE, { cause });
    this.name = 'ReloadNeeded';
  }
}

/** True for a ReloadNeeded, or for the errors browsers and pdf.js give when code fails to load. */
export function needsReload(error: unknown): boolean {
  if (error instanceof ReloadNeeded) return true;
  const message = error instanceof Error ? error.message : String(error);
  return /dynamically imported module|importing a module script failed|setting up fake worker failed/i.test(
    message,
  );
}

/**
 * `load` run once and its result kept. A failed load is not kept, so the next call tries
 * again, and it rejects with ReloadNeeded.
 */
export function lazy<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () =>
    (pending ??= load().catch((e: unknown) => {
      pending = null;
      throw new ReloadNeeded(e);
    }));
}
