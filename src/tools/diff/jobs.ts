// Work sent to the comparison worker. Only types and small helpers live here, so the page's
// bundle does not include jsdiff; jsdiff-jobs.ts does the work.
import type { CompareOptions, CompareResult } from './compare';

export type Job =
  | { kind: 'compare'; a: string; b: string; options: CompareOptions }
  | { kind: 'patch'; a: string; b: string; aName: string; bName: string };

export type JobResult<J extends Job> = J extends { kind: 'patch' } ? string : CompareResult;

export type Reply = { ok: true; result: CompareResult | string } | { ok: false; error: string };

/**
 * Without a worker a long comparison would freeze the page, so on the page the line diff gives
 * up after this many milliseconds.
 */
export const PAGE_TIMEOUT_MS = 8000;

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
