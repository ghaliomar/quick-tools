// Lays out graphs with Graphviz (viz.js, WebAssembly) off the main thread, so
// a slow layout cannot freeze the page. The page stops the worker when a
// layout takes too long.

import { instance, type Viz } from '@viz-js/viz';
import type { GraphvizJob, GraphvizReply } from './graphviz-jobs';

interface WorkerScope {
  addEventListener(type: 'message', listener: (event: MessageEvent<GraphvizJob>) => void): void;
  postMessage(message: GraphvizReply): void;
}

const scope = self as unknown as WorkerScope;
let viz: Promise<Viz> | null = null;

scope.addEventListener('message', (event) => {
  const job = event.data;
  viz ??= instance();
  viz.then(
    (ready) => {
      let reply: GraphvizReply;
      try {
        const result = ready.render(job.source, {
          format: 'svg',
          engine: job.engine,
          graphAttributes: job.graphAttributes,
          nodeAttributes: job.nodeAttributes,
          edgeAttributes: job.edgeAttributes,
        });
        reply =
          result.status === 'success'
            ? { id: job.id, ok: true, svg: result.output, warnings: result.errors }
            : { id: job.id, ok: false, errors: result.errors };
      } catch (error) {
        reply = {
          id: job.id,
          ok: false,
          errors: [{ message: error instanceof Error ? error.message : String(error) }],
        };
      }
      scope.postMessage(reply);
    },
    (error: unknown) => {
      viz = null;
      scope.postMessage({
        id: job.id,
        ok: false,
        errors: [{ message: `Graphviz could not start (${String(error)})` }],
      });
    },
  );
});
