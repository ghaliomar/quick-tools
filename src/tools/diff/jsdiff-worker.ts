// Compares texts and makes patches off the main thread, so long comparisons do not freeze the page.
import { errorText, type Job, type Reply } from './jobs';
import { runJob } from './jsdiff-jobs';

interface WorkerScope {
  addEventListener(type: 'message', listener: (event: MessageEvent<Job>) => void): void;
  postMessage(message: Reply): void;
}

const scope = self as unknown as WorkerScope;

scope.addEventListener('message', (event) => {
  let reply: Reply;
  try {
    reply = { ok: true, result: runJob(event.data) };
  } catch (error) {
    reply = { ok: false, error: errorText(error) };
  }
  scope.postMessage(reply);
});
