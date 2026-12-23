import type { SolverInput, SolverOutput } from '../types/index.ts';

export type WorkerRequest =
  | {
      id: number;
      type: 'solve';
      input: SolverInput;
    }
  | {
      id: number;
      type: 'findClosestReplacements';
      input: SolverInput;
      failedBundleIds: string[];
    };

export type WorkerResponse =
  | {
      id: number;
      ok: true;
      output: SolverOutput;
    }
  | {
      id: number;
      ok: false;
      error: string;
    };
