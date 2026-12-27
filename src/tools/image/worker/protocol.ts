// Messages between the page and an image worker.

import type { Job, JobResult } from './process';

export type WorkerRequest = Job & { id: number };

export type WorkerReply =
  | { ready: true }
  | { id: number; ok: true; result: JobResult }
  | { id: number; ok: false; error: string; reload: boolean };
