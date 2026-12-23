import {
  findClosestReplacementsCore,
  solveSchedulesCore,
} from './solverCore.ts';
import type { WorkerRequest, WorkerResponse } from './workerTypes.ts';

interface WorkerScopeLike {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse): void;
}

const workerScope = globalThis as unknown as WorkerScopeLike;

workerScope.onmessage = (event: MessageEvent<WorkerRequest>): void => {
  const req = event.data;
  try {
    const output =
      req.type === 'findClosestReplacements'
        ? findClosestReplacementsCore(req.input, req.failedBundleIds ?? [])
        : solveSchedulesCore(req.input);

    workerScope.postMessage({
      id: req.id,
      ok: true,
      output,
    });
  } catch (err) {
    workerScope.postMessage({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
