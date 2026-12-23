import type {
  ISolverEngine,
  SolverInput,
  SolverOutput,
} from '../types/index.ts';
import {
  findClosestReplacementsCore,
  solveSchedulesCore,
} from './solverCore.ts';
import type { WorkerRequest, WorkerResponse } from './workerTypes.ts';

export function createLocalSolverEngine(): ISolverEngine {
  let disposed = false;

  return {
    engineName: 'typescript',

    solve(input: SolverInput): Promise<SolverOutput> {
      if (disposed) {
        return Promise.reject(new Error('Solver engine has been disposed'));
      }
      return Promise.resolve().then(() => solveSchedulesCore(input));
    },

    findClosestReplacements(
      input: SolverInput,
      failedBundleIds: string[],
    ): Promise<SolverOutput> {
      if (disposed) {
        return Promise.reject(new Error('Solver engine has been disposed'));
      }
      return Promise.resolve().then(() =>
        findClosestReplacementsCore(input, failedBundleIds),
      );
    },

    dispose(): void {
      disposed = true;
    },
  };
}

export function createWorkerSolverEngine(): ISolverEngine {
  if (typeof Worker === 'undefined') {
    return createLocalSolverEngine();
  }

  const worker = new Worker(new URL('./solver.worker.ts', import.meta.url), {
    type: 'module',
  });

  let nextId = 1;
  let disposed = false;
  const pending = new Map<
    number,
    {
      resolve: (output: SolverOutput) => void;
      reject: (error: Error) => void;
    }
  >();

  const rejectAllPending = (error: Error): void => {
    for (const entry of pending.values()) {
      entry.reject(error);
    }
    pending.clear();
  };

  worker.onmessage = (event: MessageEvent<WorkerResponse>): void => {
    const response = event.data;
    const entry = pending.get(response.id);
    if (!entry) return;
    pending.delete(response.id);

    if (response.ok) {
      entry.resolve(response.output);
    } else {
      entry.reject(new Error(response.error));
    }
  };

  worker.onerror = (event: ErrorEvent): void => {
    const message = event.message || 'Solver worker encountered an error';
    rejectAllPending(new Error(message));
  };

  worker.onmessageerror = (): void => {
    rejectAllPending(new Error('Solver worker message deserialization failed'));
  };

  const sendRequest = (request: WorkerRequest): Promise<SolverOutput> => {
    if (disposed) {
      return Promise.reject(new Error('Solver engine has been disposed'));
    }

    return new Promise<SolverOutput>((resolve, reject) => {
      pending.set(request.id, { resolve, reject });
      try {
        worker.postMessage(request);
      } catch (err) {
        pending.delete(request.id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  };

  return {
    engineName: 'typescript',

    solve(input: SolverInput): Promise<SolverOutput> {
      return sendRequest({
        id: nextId++,
        type: 'solve',
        input,
      });
    },

    findClosestReplacements(
      input: SolverInput,
      failedBundleIds: string[],
    ): Promise<SolverOutput> {
      return sendRequest({
        id: nextId++,
        type: 'findClosestReplacements',
        input,
        failedBundleIds,
      });
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      rejectAllPending(new Error('Solver engine disposed'));
      worker.terminate();
    },
  };
}
