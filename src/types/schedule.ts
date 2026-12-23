import type { Course, DayOfWeek, EnrollableBundle } from './course.ts';
import type { RuleSet } from './rules.ts';

export type ScheduleWarningCode =
  | 'CONSENT_REQUIRED'
  | 'PREREQUISITE_REMINDER'
  | 'TBA_SCHEDULE'
  | 'LOW_SEATS'
  | 'SECTION_FULL';

export interface ScheduleWarning {
  code: ScheduleWarningCode;
  severity: 'info' | 'warning';
  courseCode: string;
  bundleId?: string;
  message: string;
}

export interface ScheduleMetrics {
  academicUnits: number;
  nonAcademicUnits: number;
  totalContactMinutes: number;
  activeDays: DayOfWeek[];
  freeDays: DayOfWeek[];
  totalGapMinutes: number;
  maxDailyLabs: number;
  maxDailyContactMinutes: number;
  earliestStartMinutes: number | null;
  latestEndMinutes: number | null;
}

export interface GeneratedSchedule {
  id: string;
  bundles: EnrollableBundle[];
  /**
   * Other bundles from the same equivalence class (identical meeting times)
   * keyed by courseCode, letting users swap section/activity without altering times.
   */
  equivalentAlternatives: Record<string, EnrollableBundle[]>;
  score: number;
  /** 0..1 fraction of courses keeping the exact same bundleId as the reference plan (Plan A). */
  similarityToReference?: number;
  /** Course codes whose bundleId differs from the reference plan. */
  changedCoursesFromReference?: string[];
  /** 1-based ranks of enabled priorityRules satisfied by this schedule (e.g., [1, 2]). */
  matchedPriorityRanks?: number[];
  metrics: ScheduleMetrics;
  warnings: ScheduleWarning[];
}

export interface SchedulePlan {
  id: string;
  name: string;
  notes: string;
  schedule: GeneratedSchedule;
  ruleTemplateId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RuleRelaxationSuggestion {
  ruleKey: string;
  label: string;
  unlockedCount: number;
  description: string;
}

export interface SolverInput {
  /** Target courses for the term basket (typically 1–10 courses). */
  courses: Course[];
  rules: RuleSet;
  /** Maximum top-ranked schedules to return (default: 50). */
  maxResults: number;
  /** Optional Plan A bundles used to score similarity and identify minimal swaps. */
  referenceBundles?: EnrollableBundle[];
  /** If true and 0 schedules match, compute single-rule relaxation suggestions. */
  computeDiagnosticsOnEmpty?: boolean;
}

export interface SolverOutput {
  schedules: GeneratedSchedule[];
  totalValidFound: number;
  truncated: boolean;
  elapsedMs: number;
  engine: 'typescript' | 'wasm';
  diagnostics: RuleRelaxationSuggestion[];
}

/**
 * Swappable solver boundary: implemented in TypeScript Web Worker for Phases 1–3,
 * with a clean drop-in path for an optional Rust/WASM engine later.
 */
export interface ISolverEngine {
  readonly engineName: 'typescript' | 'wasm';
  solve(input: SolverInput): Promise<SolverOutput>;
  findClosestReplacements(
    input: SolverInput,
    failedBundleIds: string[],
  ): Promise<SolverOutput>;
  dispose?(): void;
}
