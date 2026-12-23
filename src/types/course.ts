export type DayOfWeek = 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT';

export const DAYS_OF_WEEK: readonly DayOfWeek[] = [
  'MON',
  'TUE',
  'WED',
  'THU',
  'FRI',
  'SAT',
] as const;

export const DAY_BIT: Readonly<Record<DayOfWeek, number>> = {
  MON: 1 << 0,
  TUE: 1 << 1,
  WED: 1 << 2,
  THU: 1 << 3,
  FRI: 1 << 4,
  SAT: 1 << 5,
} as const;

export const ALL_DAYS_MASK =
  DAY_BIT.MON |
  DAY_BIT.TUE |
  DAY_BIT.WED |
  DAY_BIT.THU |
  DAY_BIT.FRI |
  DAY_BIT.SAT;

export type ComponentType = 'LEC' | 'LAB' | 'REC' | 'SEM' | 'OTHER' | (string & {});

export interface MeetingSlot {
  slotId: string;
  classId: number;
  sectionCode: string;
  componentType: ComponentType;
  /** Bitmask built from DAY_BIT (MON..SAT) for fast conflict checks. */
  dayMask: number;
  days: DayOfWeek[];
  /** Minutes from midnight (e.g., 420 = 07:00 AM, 960 = 04:00 PM), or null if TBA. */
  startMinutes: number | null;
  endMinutes: number | null;
  rawStartTime: string;
  rawEndTime: string;
  facility: string;
  isTba: boolean;
  /** True only when componentType === 'LAB' AND the parent course has isAcademic === true. */
  isAcademicLab: boolean;
}

export interface SectionComponent {
  classId: number;
  parentClassId: number | null;
  section: string;
  componentType: ComponentType;
  facility: string;
  activity: string | null;
  maxSeats: number;
  activeSeats: number;
  reservedSeats: number;
  availableSeats: number;
  requiresConsent: boolean;
  instructors: string[];
  slots: MeetingSlot[];
}

/**
 * Atomic enrollable option for a course:
 * - Linked LEC + LAB course: merges child LAB + embedded parent LEC into one bundle.
 * - Standalone LEC course (parent === null): single LEC component.
 * - Standalone LAB / activity course (parent === null, e.g., PE/HK): single LAB component with `activity`.
 */
export interface EnrollableBundle {
  bundleId: string;
  courseId: number;
  courseCode: string;
  primaryClassId: number;
  parentClassId: number | null;
  displaySection: string;
  /** Distinct activity label when present (e.g., "PICKLEBALL", "SWIMMING (MALE)"). */
  activity: string | null;
  components: SectionComponent[];
  /** Flattened meeting slots across all components in this bundle. */
  slots: MeetingSlot[];
  hasTbaSlot: boolean;
  requiresConsent: boolean;
  /** Empty array renders as "TBA". */
  instructors: string[];
  /** Bottleneck seat count across coupled components (min availableSeats). */
  availableSeats: number;
  maxSeats: number;
  isFull: boolean;
  /**
   * Canonical signature of timing + lab type used by the solver to collapse
   * time-identical sections (e.g., multiple PE activities at M 7-9 AM) into equivalence classes.
   */
  timeSignature: string;
}

export interface Course {
  courseId: number;
  courseCode: string;
  title: string;
  description: string;
  subject: string;
  courseNumber: string;
  /** Parsed numeric units stored once per course (never double-counted across LEC + LAB). */
  units: number;
  /** False for non-credit / PE / activity courses. */
  isAcademic: boolean;
  grading: string;
  contactHoursRaw: string;
  isRepeatable: boolean;
  isMultipleEnrollment: boolean;
  acadOrg: string;
  acadGroup: string;
  /** Non-blocking human-readable prerequisite notes (blank/"-" entries stripped). */
  prerequisites: string[];
  bundles: EnrollableBundle[];
  /** Sorted list of unique non-empty activity names found across bundles. */
  activities: string[];
}

export interface CourseCatalog {
  schemaVersion: 1;
  termId: number | null;
  updatedAt: string;
  /** Map keyed by normalized uppercase courseCode (e.g., "CS 101"). */
  courses: Record<string, Course>;
  /** Optional selective filter watchlist of course codes. */
  watchlist: string[];
}

export interface ImportOptions {
  /** If non-empty, only courses matching these normalized codes or prefixes are kept. */
  watchlist?: string[];
  /** Whether to treat watchlist tokens as prefix matches too (default: false, exact normalized match). */
  allowPrefixMatch?: boolean;
  /** Include non-Active or soft-deleted records (default: false). */
  includeInactive?: boolean;
}

export interface ImportReport {
  pagesProcessed: number;
  totalRawRecords: number;
  importedCourses: number;
  importedBundles: number;
  duplicatesMerged: number;
  skippedInactive: number;
  skippedByWatchlist: number;
  warnings: string[];
}

export interface ParsedImportResult {
  catalog: CourseCatalog;
  report: ImportReport;
}
