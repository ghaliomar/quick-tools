import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiagramError } from './errors.ts';
import type { GraphvizJob, GraphvizReply } from './graphviz-jobs.ts';
import {
  GraphvizRunner,
  graphvizError,
  graphvizJob,
  messageLine,
  REPLACED,
  type WorkerLike,
} from './graphviz.ts';

describe('messages', () => {
  it('finds the line number', () => {
    expect(messageLine([{ message: "syntax error in line 3 near '}'", level: 'error' }])).toBe(3);
    expect(messageLine([{ message: 'no line here' }])).toBeUndefined();
  });

  it('prefers errors to warnings', () => {
    const error = graphvizError([
      { message: 'something odd', level: 'warning' },
      { message: "syntax error in line 2 near '->'", level: 'error' },
    ]);
    expect(error).toBeInstanceOf(DiagramError);
    expect(error.message).toBe("Syntax error in line 2 near '->'");
    expect(error.line).toBe(2);
    expect(graphvizError([]).message).toMatch(/could not lay out/);
  });
});

describe('graphvizJob', () => {
  it('makes the background transparent', () => {
    expect(graphvizJob(1, { source: 'graph {}', engine: 'neato' })).toEqual({
      id: 1,
      source: 'graph {}',
      engine: 'neato',
      graphAttributes: { bgcolor: 'transparent' },
      nodeAttributes: {},
      edgeAttributes: {},
    });
  });

  it('sets light ink for dark mode as defaults the source can override', () => {
    const job = graphvizJob(2, { source: 'graph {}', engine: 'dot', colors: { ink: '#eee' } });
    expect(job.nodeAttributes).toEqual({ color: '#eee', fontcolor: '#eee' });
    expect(job.edgeAttributes).toEqual({ color: '#eee', fontcolor: '#eee' });
    expect(job.graphAttributes).toEqual({
      bgcolor: 'transparent',
      color: '#eee',
      fontcolor: '#eee',
    });
  });
});

class FakeWorker implements WorkerLike {
  jobs: GraphvizJob[] = [];
  terminated = false;
  #onMessage: ((event: MessageEvent<GraphvizReply>) => void) | null = null;
  postMessage(job: GraphvizJob) {
    this.jobs.push(job);
  }
  terminate() {
    this.terminated = true;
  }
  addEventListener(type: 'message', listener: (event: MessageEvent<GraphvizReply>) => void): void;
  addEventListener(type: 'error', listener: (event: Event) => void): void;
  addEventListener(type: string, listener: (event: MessageEvent<GraphvizReply>) => void) {
    if (type === 'message') this.#onMessage = listener;
  }
  reply(reply: GraphvizReply) {
    this.#onMessage?.({ data: reply } as MessageEvent<GraphvizReply>);
  }
}

describe('GraphvizRunner', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function setup(timeout = 1000) {
    const workers: FakeWorker[] = [];
    const runner = new GraphvizRunner(() => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    }, timeout);
    return { runner, workers };
  }

  it('keeps one worker for later graphs', async () => {
    const { runner, workers } = setup();
    const first = runner.render({ source: 'a', engine: 'dot' });
    workers[0]?.reply({ id: 1, ok: true, svg: '<svg/>', warnings: [] });
    await expect(first).resolves.toBe('<svg/>');
    const second = runner.render({ source: 'b', engine: 'dot' });
    workers[0]?.reply({ id: 2, ok: false, errors: [{ message: 'syntax error in line 1' }] });
    await expect(second).rejects.toMatchObject({ line: 1 });
    expect(workers).toHaveLength(1);
  });

  it('stops the worker after the time limit and starts a new one', async () => {
    vi.useFakeTimers();
    const { runner, workers } = setup(1000);
    const slow = runner.render({ source: 'slow', engine: 'dot' });
    const caught = slow.catch((error: unknown) => error);
    vi.advanceTimersByTime(1000);
    const error = await caught;
    expect(error).toBeInstanceOf(DiagramError);
    expect(String(error)).toMatch(/longer than 1 s/);
    expect(workers[0]?.terminated).toBe(true);
    expect(runner.running).toBe(false);
    const next = runner.render({ source: 'fast', engine: 'dot' });
    expect(workers).toHaveLength(2);
    workers[1]?.reply({ id: 2, ok: true, svg: '<svg/>', warnings: [] });
    await expect(next).resolves.toBe('<svg/>');
  });

  it('replaces a layout still in progress', async () => {
    const { runner, workers } = setup();
    const old = runner.render({ source: 'old', engine: 'dot' });
    const fresh = runner.render({ source: 'new', engine: 'dot' });
    await expect(old).rejects.toBe(REPLACED);
    expect(workers[0]?.terminated).toBe(true);
    // A late answer from the stopped worker is ignored.
    workers[0]?.reply({ id: 1, ok: true, svg: '<svg id="old"/>', warnings: [] });
    workers[1]?.reply({ id: 2, ok: true, svg: '<svg id="new"/>', warnings: [] });
    await expect(fresh).resolves.toBe('<svg id="new"/>');
  });
});
