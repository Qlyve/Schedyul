import type { DayOfWeek } from './course.ts';

export interface TimeWindow {
  id: string;
  label: string;
  /** Optional day restriction; empty or undefined applies to all days Mon–Sat. */
  days?: DayOfWeek[];
  /** Minutes from midnight (e.g., 720 = 12:00 PM). */
  startMinutes: number;
  endMinutes: number;
  enabled: boolean;
}

export interface CoursePairRule {
  id: string;
  courseA: string;
  courseB: string;
  mode: 'NOT_SAME_DAY' | 'PREFER_SAME_DAY';
  enabled: boolean;
}

export interface CourseDayAffinityRule {
  id: string;
  courseCode: string;
  avoidDays: DayOfWeek[];
  enabled: boolean;
}

export type PriorityTargetMode = 'BUNDLE' | 'TIME_SLOT';
export type PriorityComponentScope = 'ALL' | 'LEC' | 'LAB';

/**
 * Ordered hierarchical preference (index 0 = Priority #1 highest).
 * Soft-ranked lexicographically so higher priorities dominate lower ones
 * without failing with 0 results if two dreams conflict.
 */
export interface SlotPriorityRule {
  id: string;
  courseCode: string;
  mode: PriorityTargetMode;
  /** Exact preferred bundleId when mode === 'BUNDLE' (specific LEC + LAB combo). */
  preferredBundleId?: string;
  /** Target slot component(s) when mode === 'TIME_SLOT'. */
  componentScope?: PriorityComponentScope;
  /** Preferred day(s) when mode === 'TIME_SLOT'; empty means any day. */
  preferredDays?: DayOfWeek[];
  /** Preferred start bound (minutes from midnight) when mode === 'TIME_SLOT'. */
  startMinutes?: number | null;
  /** Preferred end bound (minutes from midnight) when mode === 'TIME_SLOT'. */
  endMinutes?: number | null;
  enabled: boolean;
}

export interface OptimizationWeights {
  minimizeGaps: number;
  compactDays: number;
  preferMorning: number;
  preferAfternoon: number;
  preferLightWeekEdges: number;
  preferPreferredInstructors: number;
}

export interface RuleSet {
  // --- Core Hard Time & Lab Constraints ---
  /** Earliest allowed class start time in minutes from midnight (e.g., 480 = 8:00 AM), or null. */
  earliestStartMinutes: number | null;
  /** Latest allowed class end time in minutes from midnight (e.g., 1020 = 5:00 PM), or null. */
  latestEndMinutes: number | null;
  /** Max number of lab sessions allowed on any single day (e.g., 1 = "no two labs in one day"). */
  maxLabsPerDay: number | null;
  /** When true (default), maxLabsPerDay counts only academic labs (excludes non-academic PE/HK). */
  academicLabsOnly: boolean;
  /** Disallow a lab immediately following another lab with zero gap on the same day. */
  noBackToBackLabs: boolean;
  /** Days that must have zero classes (e.g., ['SAT'] or ['MON']). */
  blockedDays: DayOfWeek[];
  /** Specific time blocks to keep clear (e.g., 12:00 PM - 1:00 PM lunch break). */
  blockedWindows: TimeWindow[];
  /** Minimum buffer gap in minutes between any two classes on the same day (0 = back-to-back allowed). */
  minGapMinutes: number;

  // --- Consent, Capacity & TBA Controls ---
  /** Exclude bundles requiring instructor consent (COI). When false, consent bundles show a warning. */
  excludeConsentRequired: boolean;
  /** Exclude bundles that currently have 0 available seats. */
  excludeFullSections: boolean;
  /** Exclude bundles containing TBA meeting times. */
  excludeTbaTimes: boolean;

  // --- Section & Activity Pinning / Filtering ---
  /** Map of normalized courseCode -> pinned bundleId. */
  lockedBundles: Record<string, string>;
  /** Bundle IDs explicitly blacklisted or marked full during enrollment. */
  excludedBundleIds: string[];
  /** Map of normalized courseCode -> allowed activity names (e.g., { "PE 12": ["PICKLEBALL"] }). */
  allowedActivities: Record<string, string[]>;

  // --- Extensible Senior-Advice & Instructor Rules ---
  /** Optional cap on total class/lab contact hours in a single day. */
  maxContactHoursPerDay: number | null;
  /** Optional cap on total academic units of courses meeting on a single day. */
  maxAcademicUnitsPerDay: number | null;
  preferredInstructors: string[];
  excludedInstructors: string[];
  coursePairRules: CoursePairRule[];
  courseDayAffinityRules: CourseDayAffinityRule[];

  // --- Ranked Course & Time-Slot Priorities (Index 0 = Highest Priority #1) ---
  priorityRules: SlotPriorityRule[];

  // --- Soft Ranking Preferences ---
  weights: OptimizationWeights;
}

export interface RuleTemplate {
  id: string;
  name: string;
  description: string;
  rules: RuleSet;
  createdAt: string;
  updatedAt: string;
}

export const DEFAULT_OPTIMIZATION_WEIGHTS: OptimizationWeights = {
  minimizeGaps: 3,
  compactDays: 2,
  preferMorning: 0,
  preferAfternoon: 0,
  preferLightWeekEdges: 0,
  preferPreferredInstructors: 2,
};

export const DEFAULT_RULE_SET: RuleSet = {
  earliestStartMinutes: null,
  latestEndMinutes: null,
  maxLabsPerDay: null,
  academicLabsOnly: true,
  noBackToBackLabs: false,
  blockedDays: [],
  blockedWindows: [],
  minGapMinutes: 0,
  excludeConsentRequired: false,
  excludeFullSections: false,
  excludeTbaTimes: false,
  lockedBundles: {},
  excludedBundleIds: [],
  allowedActivities: {},
  maxContactHoursPerDay: null,
  maxAcademicUnitsPerDay: null,
  preferredInstructors: [],
  excludedInstructors: [],
  coursePairRules: [],
  courseDayAffinityRules: [],
  priorityRules: [],
  weights: { ...DEFAULT_OPTIMIZATION_WEIGHTS },
};
