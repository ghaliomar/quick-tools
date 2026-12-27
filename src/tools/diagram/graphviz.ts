// Runs Graphviz in a module worker. One worker is kept for later graphs. A
// layout that takes longer than the time limit stops the worker, and a new
// graph sent while another is still being laid out replaces it.

import { DiagramError } from './errors';
import type { GraphvizJob, GraphvizMessage, GraphvizReply } from './graphviz-jobs';

/** Longest a layout may take, in milliseconds. */
export const GRAPHVIZ_TIMEOUT_MS = 10_000;

/** Rejection reason of a layout replaced by a newer one. */
export const REPLACED = Symbol('replaced');

export interface GraphvizRequest {
  source: string;
  engine: string;
  /** Colors for the preview in dark mode; downloads leave them out. */
  colors?: { ink: string };
}

/** The first line number in Graphviz's messages, such as "syntax error in line 3 near '}'". */
export function messageLine(messages: readonly GraphvizMessage[]): number | undefined {
  for (const { message } of messages) {
    const match = /\bline (\d+)\b/.exec(message);
    if (match) return Number(match[1]);
  }
  return undefined;
}

/** The error for a layout that failed. */
export function graphvizError(messages: readonly GraphvizMessage[]): DiagramError {
  const errors = messages.filter((entry) => entry.level !== 'warning');
  const shown = (errors.length > 0 ? errors : messages).map((entry) => entry.message.trim());
  const text = shown.filter(Boolean).join(' ') || 'Graphviz could not lay out this graph.';
  return new DiagramError(
    text.replace(/^./, (first) => first.toUpperCase()),
    messageLine(messages),
  );
}

/** The job sent to the worker: default attributes for the background and dark mode. */
export function graphvizJob(id: number, request: GraphvizRequest): GraphvizJob {
  const ink = request.colors?.ink;
  const colors: Record<string, string> = ink ? { color: ink, fontcolor: ink } : {};
  return {
    id,
    source: request.source,
    engine: request.engine,
    // The page and the background setting take the place of Graphviz's white
    // background.
    graphAttributes: { bgcolor: 'transparent', ...colors },
    nodeAttributes: { ...colors },
    edgeAttributes: { ...colors },
  };
}

export interface WorkerLike {
  postMessage(message: GraphvizJob): void;
  terminate(): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<GraphvizReply>) => void): void;
  addEventListener(type: 'error', listener: (event: Event) => void): void;
}

function startWorker(): WorkerLike {
  return new Worker(new URL('./graphviz-worker.ts', import.meta.url), { type: 'module' });
}

interface Pending {
  id: number;
  resolve: (svg: string) => void;
  reject: (reason: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class GraphvizRunner {
  #worker: WorkerLike | null = null;
  #pending: Pending | null = null;
  #next = 1;
  readonly #create: () => WorkerLike;
  readonly #timeout: number;

  constructor(create: () => WorkerLike = startWorker, timeout = GRAPHVIZ_TIMEOUT_MS) {
    this.#create = create;
    this.#timeout = timeout;
  }

  /** Whether a worker is running. */
  get running(): boolean {
    return this.#worker !== null;
  }

  #stop(): void {
    this.#worker?.terminate();
    this.#worker = null;
  }

  #settle(pending: Pending): void {
    clearTimeout(pending.timer);
    if (this.#pending === pending) this.#pending = null;
  }

  #ensureWorker(): WorkerLike {
    if (this.#worker) return this.#worker;
    const worker = this.#create();
    worker.addEventListener('message', (event) => {
      const pending = this.#pending;
      if (!pending || event.data.id !== pending.id) return;
      this.#settle(pending);
      if (event.data.ok) pending.resolve(event.data.svg);
      else pending.reject(graphvizError(event.data.errors));
    });
    worker.addEventListener('error', (event) => {
      event.preventDefault();
      if (this.#worker === worker) this.#worker = null;
      worker.terminate();
      const pending = this.#pending;
      if (!pending) return;
      this.#settle(pending);
      pending.reject(new Error('Graphviz could not be loaded.'));
    });
    this.#worker = worker;
    return worker;
  }

  /** Lays out a graph and returns Graphviz's SVG. */
  render(request: GraphvizRequest): Promise<string> {
    if (this.#pending) {
      // The worker is busy with an older graph; stop it rather than wait.
      const old = this.#pending;
      this.#settle(old);
      this.#stop();
      old.reject(REPLACED);
    }
    const worker = this.#ensureWorker();
    const id = this.#next++;
    return new Promise<string>((resolve, reject) => {
      const pending: Pending = {
        id,
        resolve,
        reject,
        timer: setTimeout(() => {
          this.#settle(pending);
          this.#stop();
          reject(
            new DiagramError(
              `The layout took longer than ${this.#timeout / 1000} s and was stopped. Another engine or a smaller graph may lay out faster.`,
            ),
          );
        }, this.#timeout),
      };
      this.#pending = pending;
      worker.postMessage(graphvizJob(id, request));
    });
  }

  /** Stops the worker. */
  dispose(): void {
    if (this.#pending) {
      const old = this.#pending;
      this.#settle(old);
      old.reject(REPLACED);
    }
    this.#stop();
  }
}
