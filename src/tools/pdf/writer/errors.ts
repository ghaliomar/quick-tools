/** The writer's worker stopped after it had started: the files open in it are gone. */
export class WriterStopped extends Error {
  constructor(cause?: unknown) {
    super('The PDF writer stopped; reload the page.', { cause });
    this.name = 'WriterStopped';
  }
}
