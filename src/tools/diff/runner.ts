// Runs jobs in a worker, one worker per job so that a job can be stopped at once. A new
// comparison stops the one before it. Where a worker cannot start, jobs run on the page.
import { errorText, type Job, type JobResult, type Reply } from './jobs';

/** Rejection reason of a comparison stopped by a newer one or by `cancel`. */
export const CANCELLED = Symbol('cancelled');

async function onPage<J extends Job>(job: J): Promise<JobResult<J>> {
  const { runJob } = await import('./jsdiff-jobs');
  return runJob(job, true) as JobResult<J>;
}

export class Runner {
  #workersWork = typeof Worker !== 'undefined';
  #active: { stop: () => void } | null = null;

  /** Stops the comparison in progress, if any. */
  cancel(): void {
    this.#active?.stop();
    this.#active = null;
  }

  run<J extends Job>(job: J): Promise<JobResult<J>> {
    if (!this.#workersWork) return onPage(job);
    let worker: Worker;
    try {
      worker = new Worker(new URL('./jsdiff-worker.ts', import.meta.url), { type: 'module' });
    } catch {
      this.#workersWork = false;
      return onPage(job);
    }
    return new Promise<JobResult<J>>((resolve, reject) => {
      let answered = false;
      const handle = {
        stop: () => {
          worker.terminate();
          reject(CANCELLED);
        },
      };
      const done = () => {
        worker.terminate();
        if (this.#active === handle) this.#active = null;
      };
      if (job.kind === 'compare') {
        this.#active?.stop();
        this.#active = handle;
      }
      worker.addEventListener('message', (event: MessageEvent<Reply>) => {
        answered = true;
        done();
        if (event.data.ok) resolve(event.data.result as JobResult<J>);
        else reject(new Error(event.data.error));
      });
      worker.addEventListener('error', (event) => {
        done();
        if (answered) return;
        // The browser would not run the worker, so this job and later ones run on the page.
        event.preventDefault();
        this.#workersWork = false;
        onPage(job).then(resolve, (error: unknown) => reject(new Error(errorText(error))));
      });
      worker.postMessage(job);
    });
  }
}
