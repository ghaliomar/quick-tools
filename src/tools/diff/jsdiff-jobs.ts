// Does the work of a job. The worker calls this, and so does the page where no worker runs.
import { compare, makePatch, type CompareResult } from './compare';
import { PAGE_TIMEOUT_MS, type Job } from './jobs';

export function runJob(job: Job, onPage = false): CompareResult | string {
  if (job.kind === 'patch') return makePatch(job.a, job.b, job.aName, job.bName);
  const options = onPage ? { ...job.options, timeout: PAGE_TIMEOUT_MS } : job.options;
  return compare(job.a, job.b, options);
}
