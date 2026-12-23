import { DAY_BIT, DAYS_OF_WEEK } from '../types/index.ts';
import type {
  Course,
  DayOfWeek,
  EnrollableBundle,
  GeneratedSchedule,
  RuleSet,
  ScheduleMetrics,
  ScheduleWarning,
  SlotPriorityRule,
} from '../types/index.ts';
import type { NormalizedRules, TimedSlot } from './normalize.ts';
import {
  daysToMask,
  getBundleDayMask,
  getTimedSlots,
  normalizeCourseCode,
  normalizeInstructor,
  normalizeRules,
} from './normalize.ts';

function popcount6(mask: number): number {
  let count = 0;
  for (let i = 0; i < 6; i++) {
    if ((mask & (1 << i)) !== 0) count++;
  }
  return count;
}

export function buildCoursesByCode(courses: readonly Course[]): Map<string, Course> {
  const map = new Map<string, Course>();
  for (const course of courses) {
    map.set(normalizeCourseCode(course.courseCode), course);
  }
  return map;
}

export function computeScheduleMetrics(
  bundles: readonly EnrollableBundle[],
  coursesByCode: ReadonlyMap<string, Course>,
  academicLabsOnly: boolean,
): ScheduleMetrics {
  let academicUnits = 0;
  let nonAcademicUnits = 0;
  const seenCourseCodes = new Set<string>();

  const slotsByDay: TimedSlot[][] = [[], [], [], [], [], []];
  const labCountsByDay = [0, 0, 0, 0, 0, 0];
  let earliestStartMinutes: number | null = null;
  let latestEndMinutes: number | null = null;

  for (const bundle of bundles) {
    const normCode = normalizeCourseCode(bundle.courseCode);
    if (!seenCourseCodes.has(normCode)) {
      seenCourseCodes.add(normCode);
      const course = coursesByCode.get(normCode);
      if (course) {
        if (course.isAcademic) {
          academicUnits += course.units;
        } else {
          nonAcademicUnits += course.units;
        }
      }
    }

    const timedSlots = getTimedSlots(bundle);
    for (const slot of timedSlots) {
      if (earliestStartMinutes === null || slot.startMinutes < earliestStartMinutes) {
        earliestStartMinutes = slot.startMinutes;
      }
      if (latestEndMinutes === null || slot.endMinutes > latestEndMinutes) {
        latestEndMinutes = slot.endMinutes;
      }

      const isQualifyingLab =
        slot.componentType === 'LAB' && (!academicLabsOnly || slot.isAcademicLab);

      for (let d = 0; d < DAYS_OF_WEEK.length; d++) {
        const bit = DAY_BIT[DAYS_OF_WEEK[d]];
        if ((slot.dayMask & bit) !== 0) {
          slotsByDay[d].push(slot);
          if (isQualifyingLab) {
            labCountsByDay[d] += 1;
          }
        }
      }
    }
  }

  const activeDays: DayOfWeek[] = [];
  const freeDays: DayOfWeek[] = [];
  let totalContactMinutes = 0;
  let totalGapMinutes = 0;
  let maxDailyLabs = 0;
  let maxDailyContactMinutes = 0;

  for (let d = 0; d < DAYS_OF_WEEK.length; d++) {
    const daySlots = slotsByDay[d];
    const dayName = DAYS_OF_WEEK[d];
    if (daySlots.length === 0) {
      freeDays.push(dayName);
      continue;
    }

    activeDays.push(dayName);
    daySlots.sort((a, b) =>
      a.startMinutes !== b.startMinutes
        ? a.startMinutes - b.startMinutes
        : a.endMinutes - b.endMinutes,
    );

    let dayContact = 0;
    for (let i = 0; i < daySlots.length; i++) {
      const curr = daySlots[i];
      dayContact += curr.endMinutes - curr.startMinutes;
      if (i > 0) {
        const prev = daySlots[i - 1];
        totalGapMinutes += Math.max(0, curr.startMinutes - prev.endMinutes);
      }
    }

    totalContactMinutes += dayContact;
    if (dayContact > maxDailyContactMinutes) {
      maxDailyContactMinutes = dayContact;
    }
    if (labCountsByDay[d] > maxDailyLabs) {
      maxDailyLabs = labCountsByDay[d];
    }
  }

  return {
    academicUnits,
    nonAcademicUnits,
    totalContactMinutes,
    activeDays,
    freeDays,
    totalGapMinutes,
    maxDailyLabs,
    maxDailyContactMinutes,
    earliestStartMinutes,
    latestEndMinutes,
  };
}

export function computeScheduleWarnings(
  bundles: readonly EnrollableBundle[],
  coursesByCode: ReadonlyMap<string, Course>,
): ScheduleWarning[] {
  const warnings: ScheduleWarning[] = [];
  const seenPrereqCourses = new Set<string>();

  for (const bundle of bundles) {
    const normCode = normalizeCourseCode(bundle.courseCode);
    const course = coursesByCode.get(normCode);

    if (bundle.requiresConsent) {
      warnings.push({
        code: 'CONSENT_REQUIRED',
        severity: 'warning',
        courseCode: bundle.courseCode,
        bundleId: bundle.bundleId,
        message: `${bundle.courseCode} (${bundle.displaySection}) requires instructor consent (COI).`,
      });
    }

    if (course && course.prerequisites.length > 0 && !seenPrereqCourses.has(normCode)) {
      seenPrereqCourses.add(normCode);
      warnings.push({
        code: 'PREREQUISITE_REMINDER',
        severity: 'info',
        courseCode: course.courseCode,
        bundleId: bundle.bundleId,
        message: `${course.courseCode} prerequisites: ${course.prerequisites.join(', ')}`,
      });
    }

    if (bundle.hasTbaSlot) {
      warnings.push({
        code: 'TBA_SCHEDULE',
        severity: 'info',
        courseCode: bundle.courseCode,
        bundleId: bundle.bundleId,
        message: `${bundle.courseCode} (${bundle.displaySection}) has TBA meeting times.`,
      });
    }

    if (bundle.isFull) {
      warnings.push({
        code: 'SECTION_FULL',
        severity: 'warning',
        courseCode: bundle.courseCode,
        bundleId: bundle.bundleId,
        message: `${bundle.courseCode} (${bundle.displaySection}) is currently full (0 available seats).`,
      });
    } else if (bundle.availableSeats > 0 && bundle.availableSeats <= 3) {
      warnings.push({
        code: 'LOW_SEATS',
        severity: 'warning',
        courseCode: bundle.courseCode,
        bundleId: bundle.bundleId,
        message: `${bundle.courseCode} (${bundle.displaySection}) has low seats remaining (${bundle.availableSeats}).`,
      });
    }
  }

  return warnings;
}

export interface ReferenceSimilarityResult {
  similarityToReference: number | undefined;
  changedCoursesFromReference: string[] | undefined;
}

export function computeReferenceSimilarity(
  bundles: readonly EnrollableBundle[],
  referenceBundles?: readonly EnrollableBundle[],
  expectedCourseCount?: number,
): ReferenceSimilarityResult {
  if (!referenceBundles || referenceBundles.length === 0) {
    return {
      similarityToReference: undefined,
      changedCoursesFromReference: undefined,
    };
  }

  const refByCode = new Map<string, string>();
  for (const ref of referenceBundles) {
    refByCode.set(normalizeCourseCode(ref.courseCode), ref.bundleId);
  }

  let unchanged = 0;
  const changed: string[] = [];

  for (const bundle of bundles) {
    const normCode = normalizeCourseCode(bundle.courseCode);
    if (refByCode.get(normCode) === bundle.bundleId) {
      unchanged += 1;
    } else {
      changed.push(bundle.courseCode);
    }
  }

  changed.sort((a, b) => a.localeCompare(b));

  const denom =
    expectedCourseCount !== undefined && expectedCourseCount > 0
      ? expectedCourseCount
      : Math.max(1, bundles.length);

  return {
    similarityToReference: unchanged / denom,
    changedCoursesFromReference: changed,
  };
}

export function matchesPriorityRule(
  bundle: EnrollableBundle,
  rule: SlotPriorityRule,
): boolean {
  if (rule.mode === 'BUNDLE') {
    return Boolean(rule.preferredBundleId && bundle.bundleId === rule.preferredBundleId);
  }

  const scope = rule.componentScope ?? 'ALL';
  const timedSlots = getTimedSlots(bundle);
  const targetSlots =
    scope === 'ALL'
      ? timedSlots
      : timedSlots.filter((s) => s.componentType.toUpperCase() === scope);

  if (targetSlots.length === 0) return false;

  const prefDayMask =
    rule.preferredDays && rule.preferredDays.length > 0
      ? daysToMask(rule.preferredDays)
      : 0;
  const startBound =
    rule.startMinutes !== undefined && rule.startMinutes !== null
      ? rule.startMinutes
      : null;
  const endBound =
    rule.endMinutes !== undefined && rule.endMinutes !== null
      ? rule.endMinutes
      : null;

  for (const slot of targetSlots) {
    if (prefDayMask !== 0 && (slot.dayMask & ~prefDayMask) !== 0) {
      return false;
    }
    if (startBound !== null && slot.startMinutes < startBound) {
      return false;
    }
    if (endBound !== null && slot.endMinutes > endBound) {
      return false;
    }
  }

  return true;
}

const EMPTY_PRIORITY_MATCH: { matchedRanks: number[]; bonusScore: number } = {
  matchedRanks: [],
  bonusScore: 0,
};

/**
 * Evaluates ordered enabled priorityRules against a schedule's bundles.
 * Returns 1-based matched priority ranks and a strictly hierarchical lexicographic bonus
 * so Rank #1 always dominates any combination of lower ranks.
 */
export function evaluatePriorityMatches(
  bundles: readonly EnrollableBundle[],
  priorityRules: readonly SlotPriorityRule[] | undefined,
  alreadyFilteredEnabled = false,
): { matchedRanks: number[]; bonusScore: number } {
  if (!priorityRules || priorityRules.length === 0) {
    return EMPTY_PRIORITY_MATCH;
  }
  const enabledRules = alreadyFilteredEnabled
    ? priorityRules
    : priorityRules.filter((r) => r.enabled);
  if (enabledRules.length === 0) {
    return EMPTY_PRIORITY_MATCH;
  }

  const bundleByNormCode = new Map<string, EnrollableBundle>();
  for (const b of bundles) {
    bundleByNormCode.set(normalizeCourseCode(b.courseCode), b);
  }

  const matchedRanks: number[] = [];
  let bonusScore = 0;
  const effectiveCount = Math.min(enabledRules.length, 15);

  for (let idx = 0; idx < enabledRules.length; idx += 1) {
    const rule = enabledRules[idx];
    const targetBundle = bundleByNormCode.get(normalizeCourseCode(rule.courseCode));
    if (!targetBundle) continue;

    if (matchesPriorityRule(targetBundle, rule)) {
      matchedRanks.push(idx + 1);
      if (idx < effectiveCount) {
        bonusScore += 2 ** (effectiveCount - 1 - idx) * 1000;
      } else {
        bonusScore += 500;
      }
    }
  }

  return { matchedRanks, bonusScore };
}

export function computeScheduleScore(
  bundles: readonly EnrollableBundle[],
  metrics: ScheduleMetrics,
  normRules: NormalizedRules,
  similarityToReference?: number,
): number {
  const { weights } = normRules.rules;
  let score = 0;

  // 0. Hierarchical Ranked Course / Time-Slot Priorities (Rank #1 dominates lower ranks)
  if (normRules.enabledPriorityRules.length > 0) {
    const { bonusScore: priorityBonus } = evaluatePriorityMatches(
      bundles,
      normRules.enabledPriorityRules,
      true,
    );
    score += priorityBonus;
  }

  // 1. Minimize gaps
  if (weights.minimizeGaps !== 0) {
    score -= weights.minimizeGaps * (metrics.totalGapMinutes / 15);
  }

  // 2. Compact days (reward free days)
  if (weights.compactDays !== 0) {
    score += weights.compactDays * metrics.freeDays.length * 10;
  }

  // 3 & 4 & 5. Morning / Afternoon / Light Week Edges
  if (
    weights.preferMorning !== 0 ||
    weights.preferAfternoon !== 0 ||
    weights.preferLightWeekEdges !== 0
  ) {
    let timedCount = 0;
    let morningSum = 0;
    let afternoonSum = 0;
    let edgeMinutes = 0;
    const edgeMask = DAY_BIT.MON | DAY_BIT.SAT;

    for (const bundle of bundles) {
      for (const slot of bundle.slots) {
        if (
          slot.isTba ||
          slot.dayMask === 0 ||
          slot.startMinutes === null ||
          slot.endMinutes === null ||
          slot.endMinutes <= slot.startMinutes
        ) {
          continue;
        }
        const midpoint = (slot.startMinutes + slot.endMinutes) / 2;
        const dayOccurrences = popcount6(slot.dayMask);
        timedCount += dayOccurrences;
        morningSum += ((780 - midpoint) / 60) * dayOccurrences;
        afternoonSum += ((midpoint - 720) / 60) * dayOccurrences;

        const edgeOccurrences = popcount6(slot.dayMask & edgeMask);
        if (edgeOccurrences > 0) {
          edgeMinutes += (slot.endMinutes - slot.startMinutes) * edgeOccurrences;
        }
      }
    }

    if (timedCount > 0) {
      if (weights.preferMorning !== 0) {
        score += weights.preferMorning * (morningSum / timedCount) * 5;
      }
      if (weights.preferAfternoon !== 0) {
        score += weights.preferAfternoon * (afternoonSum / timedCount) * 5;
      }
    }

    if (weights.preferLightWeekEdges !== 0) {
      score -= weights.preferLightWeekEdges * (edgeMinutes / 30);
    }
  }

  // 6. Preferred instructors
  if (weights.preferPreferredInstructors !== 0 && normRules.preferredInstructors.size > 0) {
    let preferredBundleCount = 0;
    for (const bundle of bundles) {
      for (const inst of bundle.instructors) {
        if (normRules.preferredInstructors.has(normalizeInstructor(inst))) {
          preferredBundleCount += 1;
          break;
        }
      }
    }
    score += weights.preferPreferredInstructors * preferredBundleCount * 10;
  }

  // 7. PREFER_SAME_DAY pair rules
  if (normRules.preferSameDayPairs.length > 0) {
    const dayMaskByCode = new Map<string, number>();
    for (const bundle of bundles) {
      const normCode = normalizeCourseCode(bundle.courseCode);
      const prev = dayMaskByCode.get(normCode) ?? 0;
      dayMaskByCode.set(normCode, prev | getBundleDayMask(bundle));
    }

    for (const [courseA, courseB] of normRules.preferSameDayPairs) {
      const maskA = dayMaskByCode.get(courseA);
      const maskB = dayMaskByCode.get(courseB);
      if (maskA !== undefined && maskB !== undefined) {
        const shared = maskA & maskB;
        if (shared !== 0) {
          score += 20 + 5 * popcount6(shared);
        }
      }
    }
  }

  // 8. Reference similarity ranking boost
  if (similarityToReference !== undefined) {
    score += similarityToReference * 10_000;
  }

  return Math.round(score * 100) / 100;
}

export function recomputeScheduleDerivedFields(
  schedule: GeneratedSchedule,
  courses: Course[],
  rules: RuleSet,
  referenceBundles?: EnrollableBundle[],
): GeneratedSchedule {
  const coursesByCode = buildCoursesByCode(courses);
  const normRules = normalizeRules(rules);
  const metrics = computeScheduleMetrics(
    schedule.bundles,
    coursesByCode,
    rules.academicLabsOnly,
  );
  const warnings = computeScheduleWarnings(schedule.bundles, coursesByCode);
  const { similarityToReference, changedCoursesFromReference } =
    computeReferenceSimilarity(schedule.bundles, referenceBundles);
  const score = computeScheduleScore(
    schedule.bundles,
    metrics,
    normRules,
    similarityToReference,
  );

  const { matchedRanks } = evaluatePriorityMatches(
    schedule.bundles,
    rules.priorityRules,
  );

  const updated: GeneratedSchedule = {
    ...schedule,
    score,
    metrics,
    warnings,
  };

  if (matchedRanks.length > 0) {
    updated.matchedPriorityRanks = matchedRanks;
  } else {
    delete updated.matchedPriorityRanks;
  }

  if (similarityToReference !== undefined) {
    updated.similarityToReference = similarityToReference;
    updated.changedCoursesFromReference = changedCoursesFromReference;
  } else {
    delete updated.similarityToReference;
    delete updated.changedCoursesFromReference;
  }

  return updated;
}
