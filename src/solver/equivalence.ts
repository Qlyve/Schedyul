import { DAY_BIT, DAYS_OF_WEEK } from '../types/index.ts';
import type { Course, EnrollableBundle } from '../types/index.ts';
import type { NormalizedRules, TimedSlot } from './normalize.ts';
import {
  getTimedSlots,
  normalizeCourseCode,
  normalizeInstructor,
} from './normalize.ts';

export interface EquivalenceClass {
  course: Course;
  normCode: string;
  timeSignature: string;
  representative: EnrollableBundle;
  alternatives: EnrollableBundle[];
  hasReferenceMatch: boolean;
  hasPreferredInstructor: boolean;
  timedSlots: TimedSlot[];
  totalDayMask: number;
  perDayLabCounts: [number, number, number, number, number, number];
  perDayLabSlots: [
    TimedSlot[],
    TimedSlot[],
    TimedSlot[],
    TimedSlot[],
    TimedSlot[],
    TimedSlot[],
  ];
  perDayContactMinutes: [number, number, number, number, number, number];
}

export function bundleHasPreferredInstructor(
  bundle: EnrollableBundle,
  preferredInstructors: ReadonlySet<string>,
): boolean {
  if (preferredInstructors.size === 0) return false;
  for (const inst of bundle.instructors) {
    if (preferredInstructors.has(normalizeInstructor(inst))) {
      return true;
    }
  }
  return false;
}

export function compareBundlePriority(
  a: EnrollableBundle,
  b: EnrollableBundle,
  referenceBundleId: string | undefined,
  preferredInstructors: ReadonlySet<string>,
  priorityBundleRankMap?: ReadonlyMap<string, number>,
): number {
  // 1. Matches referenceBundles
  const aRef = referenceBundleId !== undefined && a.bundleId === referenceBundleId ? 1 : 0;
  const bRef = referenceBundleId !== undefined && b.bundleId === referenceBundleId ? 1 : 0;
  if (aRef !== bRef) return bRef - aRef;

  // 1b. Matches highest-ranked explicit BUNDLE priority preference
  if (priorityBundleRankMap && priorityBundleRankMap.size > 0) {
    const aRank = priorityBundleRankMap.get(a.bundleId) ?? Number.MAX_SAFE_INTEGER;
    const bRank = priorityBundleRankMap.get(b.bundleId) ?? Number.MAX_SAFE_INTEGER;
    if (aRank !== bRank) return aRank - bRank;
  }

  // 2. Non-full (!isFull)
  const aNotFull = !a.isFull ? 1 : 0;
  const bNotFull = !b.isFull ? 1 : 0;
  if (aNotFull !== bNotFull) return bNotFull - aNotFull;

  // 3. No consent required (!requiresConsent)
  const aNoConsent = !a.requiresConsent ? 1 : 0;
  const bNoConsent = !b.requiresConsent ? 1 : 0;
  if (aNoConsent !== bNoConsent) return bNoConsent - aNoConsent;

  // 4. Matches preferredInstructors
  const aPref = bundleHasPreferredInstructor(a, preferredInstructors) ? 1 : 0;
  const bPref = bundleHasPreferredInstructor(b, preferredInstructors) ? 1 : 0;
  if (aPref !== bPref) return bPref - aPref;

  // 5. Highest availableSeats
  if (a.availableSeats !== b.availableSeats) {
    return b.availableSeats - a.availableSeats;
  }

  // 6. Lowest primaryClassId (deterministic tie-break)
  if (a.primaryClassId !== b.primaryClassId) {
    return a.primaryClassId - b.primaryClassId;
  }

  return a.bundleId.localeCompare(b.bundleId);
}

export function buildEquivalenceClasses(
  course: Course,
  survivingBundles: EnrollableBundle[],
  referenceBundleId: string | undefined,
  normRules: NormalizedRules,
  prioritizeReferenceClass: boolean,
): EquivalenceClass[] {
  if (survivingBundles.length === 0) return [];

  const groups = new Map<string, EnrollableBundle[]>();
  for (const bundle of survivingBundles) {
    const sig = bundle.timeSignature;
    let list = groups.get(sig);
    if (!list) {
      list = [];
      groups.set(sig, list);
    }
    list.push(bundle);
  }

  const academicLabsOnly = normRules.rules.academicLabsOnly;
  const normCourseCode = normalizeCourseCode(course.courseCode);
  const priorityBundleRankMap = new Map<string, number>();
  const rawPriorityRules = normRules.rules.priorityRules ?? [];
  rawPriorityRules.forEach((rule, idx) => {
    if (
      rule.enabled &&
      rule.mode === 'BUNDLE' &&
      rule.preferredBundleId &&
      normalizeCourseCode(rule.courseCode) === normCourseCode &&
      !priorityBundleRankMap.has(rule.preferredBundleId)
    ) {
      priorityBundleRankMap.set(rule.preferredBundleId, idx);
    }
  });

  const classes: EquivalenceClass[] = [];

  for (const [timeSignature, group] of groups.entries()) {
    const sorted = [...group].sort((a, b) =>
      compareBundlePriority(
        a,
        b,
        referenceBundleId,
        normRules.preferredInstructors,
        priorityBundleRankMap,
      ),
    );
    const representative = sorted[0];
    const alternatives = sorted.slice(1);
    const hasReferenceMatch =
      referenceBundleId !== undefined && representative.bundleId === referenceBundleId;
    const hasPreferredInstructor = bundleHasPreferredInstructor(
      representative,
      normRules.preferredInstructors,
    );

    const timedSlots = getTimedSlots(representative);
    let totalDayMask = 0;
    const perDayLabCounts: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
    const perDayLabSlots: [
      TimedSlot[],
      TimedSlot[],
      TimedSlot[],
      TimedSlot[],
      TimedSlot[],
      TimedSlot[],
    ] = [[], [], [], [], [], []];
    const perDayContactMinutes: [number, number, number, number, number, number] = [
      0, 0, 0, 0, 0, 0,
    ];

    for (const slot of timedSlots) {
      totalDayMask |= slot.dayMask;
      const duration = slot.endMinutes - slot.startMinutes;
      const isQualifyingLab =
        slot.componentType === 'LAB' && (!academicLabsOnly || slot.isAcademicLab);

      for (let d = 0; d < DAYS_OF_WEEK.length; d++) {
        const bit = DAY_BIT[DAYS_OF_WEEK[d]];
        if ((slot.dayMask & bit) !== 0) {
          perDayContactMinutes[d] += duration;
          if (isQualifyingLab) {
            perDayLabCounts[d] += 1;
            perDayLabSlots[d].push(slot);
          }
        }
      }
    }

    classes.push({
      course,
      normCode: normalizeCourseCode(course.courseCode),
      timeSignature,
      representative,
      alternatives,
      hasReferenceMatch,
      hasPreferredInstructor,
      timedSlots,
      totalDayMask,
      perDayLabCounts,
      perDayLabSlots,
      perDayContactMinutes,
    });
  }

  classes.sort((a, b) => {
    if (prioritizeReferenceClass && a.hasReferenceMatch !== b.hasReferenceMatch) {
      return a.hasReferenceMatch ? -1 : 1;
    }
    return compareBundlePriority(
      a.representative,
      b.representative,
      referenceBundleId,
      normRules.preferredInstructors,
      priorityBundleRankMap,
    );
  });

  return classes;
}
