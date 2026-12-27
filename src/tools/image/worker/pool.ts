// Runs jobs in up to two workers. A large image (above 40 million pixels) runs alone, because
// it needs a lot of memory. A worker is replaced after a large image or a failed job, which
// gives its memory back to the browser.

import { limits } from '../formats';
import type { Job, JobResult } from './process';
import type { WorkerReply } from './protocol';

export const RELOAD_MESSAGE = 'The page was updated; reload it to continue.';
export const STOPPED_MESSAGE = 'The worker stopped, possibly because it ran out of memory.';

export interface PoolTask {
  /** Width times height, from the file's header. */
  pixels: number;
  /** Reads the file and makes the job when the task starts. */
  job: () => Promise<Job>;
  onStart: () => void;
  onDone: (result: JobResult) => void;
  onError: (message: string) => void;
}

/** True when a task of `pixels` can start while tasks of `running` pixels run. */
export function canStart(
  pixels: number,
  running: readonly number[],
  max = limits.workers,
): boolean {
  if (running.length === 0) return true;
  if (running.length >= max) return false;
  if (pixels > limits.alonePixels) return false;
  return running.every((p) => p <= limits.alonePixels);
}

interface Slot {
  worker: Worker;
  started: boolean;
  task: PoolTask | null;
  pixels: number;
  /** Replace the worker when its task ends. */
  retire: boolean;
}

export class Pool {
  private queue: PoolTask[] = [];
  private slots: Slot[] = [];
  private next = 1;

  constructor(private readonly onIdle: () => void) {}

  get busy(): boolean {
    return this.queue.length > 0 || this.slots.some((s) => s.task);
  }

  add(tasks: readonly PoolTask[]): void {
    this.queue.push(...tasks);
    this.pump();
  }

  /** Stops every worker and drops the queue. Tasks that were waiting or running get no callback. */
  cancel(): void {
    this.queue = [];
    for (const s of this.slots) s.worker.terminate();
    this.slots = [];
  }

  private pump(): void {
    for (;;) {
      const task = this.queue[0];
      if (!task) break;
      const running = this.slots.filter((s) => s.task).map((s) => s.pixels);
      if (!canStart(task.pixels, running)) break;
      this.queue.shift();
      this.start(task, this.idleSlot());
    }
    if (!this.busy) this.onIdle();
  }

  private idleSlot(): Slot {
    const idle = this.slots.find((s) => !s.task);
    if (idle) return idle;
    const worker = new Worker(new URL('./image.worker.ts', import.meta.url), { type: 'module' });
    const slot: Slot = { worker, started: false, task: null, pixels: 0, retire: false };
    worker.addEventListener('message', (event: MessageEvent<WorkerReply>) => {
      const reply = event.data;
      if ('ready' in reply) {
        slot.started = true;
        return;
      }
      const task = slot.task;
      if (!task) return;
      if (reply.ok) task.onDone(reply.result);
      else {
        slot.retire = true;
        task.onError(reply.reload ? RELOAD_MESSAGE : reply.error);
      }
      this.finish(slot);
    });
    // Before the worker has started, an error means its script did not load, as after a new
    // deploy. After it, the worker crashed, most likely out of memory.
    worker.addEventListener('error', (event) => {
      event.preventDefault();
      const task = slot.task;
      slot.retire = true;
      task?.onError(slot.started ? STOPPED_MESSAGE : RELOAD_MESSAGE);
      this.finish(slot);
    });
    this.slots.push(slot);
    return slot;
  }

  private start(task: PoolTask, slot: Slot): void {
    slot.task = task;
    slot.pixels = task.pixels;
    slot.retire = task.pixels > limits.alonePixels;
    task.onStart();
    task.job().then(
      (job) => {
        if (slot.task !== task) return;
        const id = this.next++;
        slot.worker.postMessage({ ...job, id }, [job.bytes.buffer]);
      },
      (e: unknown) => {
        if (slot.task !== task) return;
        task.onError(e instanceof Error ? e.message : String(e));
        this.finish(slot);
      },
    );
  }

  private finish(slot: Slot): void {
    slot.task = null;
    slot.pixels = 0;
    if (slot.retire) {
      slot.worker.terminate();
      this.slots = this.slots.filter((s) => s !== slot);
    }
    this.pump();
  }
}
