import { DAY_BIT, DAYS_OF_WEEK } from '../types/index.ts';
import type {
  Course,
  DayOfWeek,
  EnrollableBundle,
  GeneratedSchedule,
  RuleRelaxationSuggestion,
  ScheduleMetrics,
  SolverInput,
  SolverOutput,
} from '../types/index.ts';
import { computeRuleRelaxationDiagnostics } from './diagnostics.ts';
import { buildEquivalenceClasses } from './equivalence.ts';
import type { EquivalenceClass } from './equivalence.ts';
import { filterCourseBundles } from './filtering.ts';
import {
  buildCoursesByCode,
  computeReferenceSimilarity,
  computeScheduleScore,
  computeScheduleWarnings,
  evaluatePriorityMatches,
} from './metrics.ts';
import type { TimedSlot } from './normalize.ts';
import { normalizeCourseCode, normalizeRules } from './normalize.ts';

export const MAX_VALID_SCHEDULES = 10_000;
export const MAX_RECURSIVE_STEPS = 200_000;
export const DEFAULT_MAX_RESULTS = 50;

interface CourseWorkItem {
  originalIndex: number;
  course: Course;
  normCode: string;
  classes: EquivalenceClass[];
  refClass: EquivalenceClass | undefined;
  nonRefClasses: EquivalenceClass[];
}

interface CandidateSolution {
  orderedClasses: EquivalenceClass[];
  metrics: ScheduleMetrics;
  score: number;
  similarityToReference: number | undefined;
  tieKey: string;
}

function compareCandidatesDesc(a: CandidateSolution, b: CandidateSolution): number {
  if (
    a.similarityToReference !== undefined &&
    b.similarityToReference !== undefined &&
    a.similarityToReference !== b.similarityToReference
  ) {
    return b.similarityToReference - a.similarityToReference;
  }
  if (a.score !== b.score) {
    return b.score - a.score;
  }
  return a.tieKey.localeCompare(b.tieKey);
}

/**
 * Min-heap ordered by WORST candidate at index 0 so we can maintain top-K
 * in O(log K) without sorting 10,000 full schedule objects.
 */
class TopKCandidateHeap {
  private readonly items: CandidateSolution[] = [];
  private readonly capacity: number;

  constructor(capacity: number) {
    this.capacity = capacity;
  }

  push(candidate: CandidateSolution): void {
    if (this.capacity <= 0) return;

    if (this.items.length < this.capacity) {
      this.items.push(candidate);
      this.siftUp(this.items.length - 1);
      return;
    }

    // If new candidate is strictly better than the worst (root), replace root
    if (compareCandidatesDesc(candidate, this.items[0]) < 0) {
      this.items[0] = candidate;
      this.siftDown(0);
    }
  }

  isFull(): boolean {
    return this.capacity > 0 && this.items.length >= this.capacity;
  }

  worstSimilarity(): number | undefined {
    if (!this.isFull()) return undefined;
    return this.items[0].similarityToReference;
  }

  toSortedArray(): CandidateSolution[] {
    return [...this.items].sort(compareCandidatesDesc);
  }

  private siftUp(idx: number): void {
    let i = idx;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      // Heap root is the WORST item (largest under compareCandidatesDesc)
      if (compareCandidatesDesc(this.items[i], this.items[parent]) > 0) {
        const tmp = this.items[i];
        this.items[i] = this.items[parent];
        this.items[parent] = tmp;
        i = parent;
      } else {
        break;
      }
    }
  }

  private siftDown(idx: number): void {
    let i = idx;
    const n = this.items.length;
    while (true) {
      const left = i * 2 + 1;
      const right = left + 1;
      let worst = i;

      if (left < n && compareCandidatesDesc(this.items[left], this.items[worst]) > 0) {
        worst = left;
      }
      if (right < n && compareCandidatesDesc(this.items[right], this.items[worst]) > 0) {
        worst = right;
      }
      if (worst === i) break;

      const tmp = this.items[i];
      this.items[i] = this.items[worst];
      this.items[worst] = tmp;
      i = worst;
    }
  }
}

function buildMetricsFromSearchState(
  placedSlotsByDay: readonly (readonly TimedSlot[])[],
  labCountsByDay: readonly number[],
  contactMinutesByDay: readonly number[],
  academicUnits: number,
  nonAcademicUnits: number,
): ScheduleMetrics {
  const activeDays: DayOfWeek[] = [];
  const freeDays: DayOfWeek[] = [];
  let totalContactMinutes = 0;
  let totalGapMinutes = 0;
  let maxDailyLabs = 0;
  let maxDailyContactMinutes = 0;
  let earliestStartMinutes: number | null = null;
  let latestEndMinutes: number | null = null;

  for (let d = 0; d < DAYS_OF_WEEK.length; d++) {
    const daySlots = placedSlotsByDay[d];
    const dayName = DAYS_OF_WEEK[d];
    if (daySlots.length === 0) {
      freeDays.push(dayName);
      continue;
    }

    activeDays.push(dayName);
    const dayContact = contactMinutesByDay[d];
    totalContactMinutes += dayContact;
    if (dayContact > maxDailyContactMinutes) {
      maxDailyContactMinutes = dayContact;
    }
    if (labCountsByDay[d] > maxDailyLabs) {
      maxDailyLabs = labCountsByDay[d];
    }

    if (daySlots.length === 1) {
      const only = daySlots[0];
      if (earliestStartMinutes === null || only.startMinutes < earliestStartMinutes) {
        earliestStartMinutes = only.startMinutes;
      }
      if (latestEndMinutes === null || only.endMinutes > latestEndMinutes) {
        latestEndMinutes = only.endMinutes;
      }
    } else {
      const sorted = [...daySlots].sort((a, b) =>
        a.startMinutes !== b.startMinutes
          ? a.startMinutes - b.startMinutes
          : a.endMinutes - b.endMinutes,
      );
      if (
        earliestStartMinutes === null ||
        sorted[0].startMinutes < earliestStartMinutes
      ) {
        earliestStartMinutes = sorted[0].startMinutes;
      }
      for (let i = 0; i < sorted.length; i++) {
        const curr = sorted[i];
        if (latestEndMinutes === null || curr.endMinutes > latestEndMinutes) {
          latestEndMinutes = curr.endMinutes;
        }
        if (i > 0) {
          totalGapMinutes += Math.max(0, curr.startMinutes - sorted[i - 1].endMinutes);
        }
      }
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

export function solveSchedulesCore(input: SolverInput): SolverOutput {
  const startMs = performance.now();

  if (input.courses.length === 0) {
    return {
      schedules: [],
      totalValidFound: 0,
      truncated: false,
      elapsedMs: Math.max(0, performance.now() - startMs),
      engine: 'typescript',
      diagnostics: [],
    };
  }

  const maxResults =
    Number.isFinite(input.maxResults) && input.maxResults >= 0
      ? Math.floor(input.maxResults)
      : DEFAULT_MAX_RESULTS;

  const normRules = normalizeRules(input.rules);
  const coursesByCode = buildCoursesByCode(input.courses);

  const referenceBundleIdByCourse = new Map<string, string>();
  const hasReference = Boolean(input.referenceBundles && input.referenceBundles.length > 0);
  if (input.referenceBundles) {
    for (const ref of input.referenceBundles) {
      referenceBundleIdByCourse.set(normalizeCourseCode(ref.courseCode), ref.bundleId);
    }
  }

  // Constant unit totals for the target course basket
  let basketAcademicUnits = 0;
  let basketNonAcademicUnits = 0;
  const seenBasketCourses = new Set<string>();

  const workItems: CourseWorkItem[] = [];
  let hasEmptyCourse = false;

  for (let i = 0; i < input.courses.length; i++) {
    const course = input.courses[i];
    const normCode = normalizeCourseCode(course.courseCode);
    if (!seenBasketCourses.has(normCode)) {
      seenBasketCourses.add(normCode);
      if (course.isAcademic) {
        basketAcademicUnits += course.units;
      } else {
        basketNonAcademicUnits += course.units;
      }
    }

    const surviving = filterCourseBundles(course, normRules);
    const refBundleId = referenceBundleIdByCourse.get(normCode);
    const classes = buildEquivalenceClasses(
      course,
      surviving,
      refBundleId,
      normRules,
      hasReference,
    );

    if (classes.length === 0) {
      hasEmptyCourse = true;
    }

    const refClass = classes.find((c) => c.hasReferenceMatch);
    const nonRefClasses =
      refClass !== undefined
        ? classes.filter((c) => c !== refClass)
        : classes;

    workItems.push({
      originalIndex: i,
      course,
      normCode,
      classes,
      refClass,
      nonRefClasses,
    });
  }

  if (hasEmptyCourse) {
    const diagnostics: RuleRelaxationSuggestion[] = input.computeDiagnosticsOnEmpty
      ? computeRuleRelaxationDiagnostics(input, solveSchedulesCore)
      : [];

    return {
      schedules: [],
      totalValidFound: 0,
      truncated: false,
      elapsedMs: Math.max(0, performance.now() - startMs),
      engine: 'typescript',
      diagnostics,
    };
  }

  // MRV ordering: fewest equivalence classes first
  const mrvItems = [...workItems].sort((a, b) =>
    a.classes.length !== b.classes.length
      ? a.classes.length - b.classes.length
      : a.normCode.localeCompare(b.normCode),
  );

  const nCourses = mrvItems.length;
  const placedSlotsByDay: TimedSlot[][] = [[], [], [], [], [], []];
  const placedLabSlotsByDay: TimedSlot[][] = [[], [], [], [], [], []];
  const labCountsByDay = [0, 0, 0, 0, 0, 0];
  const contactMinutesByDay = [0, 0, 0, 0, 0, 0];
  const academicUnitsByDay = [0, 0, 0, 0, 0, 0];
  const courseDayMaskByNormCode = new Map<string, number>();
  const chosenByMrvIndex = new Array<EquivalenceClass>(nCourses);

  const minGap = input.rules.minGapMinutes > 0 ? input.rules.minGapMinutes : 0;
  const maxLabsPerDay = input.rules.maxLabsPerDay;
  const noBackToBackLabs = input.rules.noBackToBackLabs;
  const maxContactMinutesPerDay =
    input.rules.maxContactHoursPerDay !== null
      ? input.rules.maxContactHoursPerDay * 60
      : null;
  const maxAcademicUnitsPerDay = input.rules.maxAcademicUnitsPerDay;

  let totalValidFound = 0;
  let recursiveSteps = 0;
  let truncated = false;
  const topHeap = new TopKCandidateHeap(maxResults);

  function canPlace(eqClass: EquivalenceClass): boolean {
    // 1. NOT_SAME_DAY coursePairRules
    const forbiddenPeers = normRules.notSameDayMap.get(eqClass.normCode);
    if (forbiddenPeers !== undefined && eqClass.totalDayMask !== 0) {
      for (const peerCode of forbiddenPeers) {
        const peerMask = courseDayMaskByNormCode.get(peerCode);
        if (peerMask !== undefined && (peerMask & eqClass.totalDayMask) !== 0) {
          return false;
        }
      }
    }

    // 2. Per-day constraints
    for (let d = 0; d < DAYS_OF_WEEK.length; d++) {
      const bit = DAY_BIT[DAYS_OF_WEEK[d]];
      if ((eqClass.totalDayMask & bit) === 0) continue;

      if (
        maxLabsPerDay !== null &&
        labCountsByDay[d] + eqClass.perDayLabCounts[d] > maxLabsPerDay
      ) {
        return false;
      }

      if (
        maxContactMinutesPerDay !== null &&
        contactMinutesByDay[d] + eqClass.perDayContactMinutes[d] > maxContactMinutesPerDay
      ) {
        return false;
      }

      if (
        maxAcademicUnitsPerDay !== null &&
        eqClass.course.isAcademic &&
        academicUnitsByDay[d] + eqClass.course.units > maxAcademicUnitsPerDay
      ) {
        return false;
      }

      if (noBackToBackLabs && eqClass.perDayLabSlots[d].length > 0) {
        const candLabs = eqClass.perDayLabSlots[d];
        for (let i = 0; i < candLabs.length; i++) {
          const a = candLabs[i];
          for (let j = i + 1; j < candLabs.length; j++) {
            const b = candLabs[j];
            if (
              Math.max(a.startMinutes, b.startMinutes) <=
              Math.min(a.endMinutes, b.endMinutes)
            ) {
              return false;
            }
          }
          const placedLabs = placedLabSlotsByDay[d];
          for (let k = 0; k < placedLabs.length; k++) {
            const p = placedLabs[k];
            if (
              Math.max(a.startMinutes, p.startMinutes) <=
              Math.min(a.endMinutes, p.endMinutes)
            ) {
              return false;
            }
          }
        }
      }

      const existingSlots = placedSlotsByDay[d];
      if (existingSlots.length > 0) {
        const candSlots = eqClass.timedSlots;
        for (let i = 0; i < candSlots.length; i++) {
          const cand = candSlots[i];
          if ((cand.dayMask & bit) === 0) continue;

          for (let j = 0; j < existingSlots.length; j++) {
            const placed = existingSlots[j];
            if (
              cand.startMinutes - minGap < placed.endMinutes &&
              placed.startMinutes - minGap < cand.endMinutes
            ) {
              return false;
            }
          }
        }
      }
    }

    return true;
  }

  function recordValidLeaf(): void {
    totalValidFound += 1;

    if (maxResults > 0) {
      let unchangedCount = 0;
      if (hasReference) {
        for (let i = 0; i < nCourses; i++) {
          if (chosenByMrvIndex[i].hasReferenceMatch) {
            unchangedCount += 1;
          }
        }
      }

      const similarityToReference = hasReference
        ? unchangedCount / nCourses
        : undefined;

      // Skip expensive leaf materialization/scoring if heap is already full of strictly higher similarity
      const worstSim = topHeap.worstSimilarity();
      const canSkipLeaf =
        hasReference &&
        similarityToReference !== undefined &&
        worstSim !== undefined &&
        similarityToReference < worstSim;

      if (!canSkipLeaf) {
        const orderedClasses = new Array<EquivalenceClass>(nCourses);
        const orderedBundles = new Array<EnrollableBundle>(nCourses);
        const tieIds = new Array<string>(nCourses);

        for (let i = 0; i < nCourses; i++) {
          const eq = chosenByMrvIndex[i];
          const origIdx = mrvItems[i].originalIndex;
          orderedClasses[origIdx] = eq;
          orderedBundles[origIdx] = eq.representative;
          tieIds[origIdx] = eq.representative.bundleId;
        }

        const metrics = buildMetricsFromSearchState(
          placedSlotsByDay,
          labCountsByDay,
          contactMinutesByDay,
          basketAcademicUnits,
          basketNonAcademicUnits,
        );

        const score = computeScheduleScore(
          orderedBundles,
          metrics,
          normRules,
          similarityToReference,
        );

        topHeap.push({
          orderedClasses,
          metrics,
          score,
          similarityToReference,
          tieKey: tieIds.join('+'),
        });
      }
    }

    if (totalValidFound >= MAX_VALID_SCHEDULES) {
      truncated = true;
    }
  }

  function pushClassState(
    depth: number,
    eqClass: EquivalenceClass,
    addedSlotCounts: number[],
    addedLabCounts: number[],
  ): number | undefined {
    chosenByMrvIndex[depth] = eqClass;
    const prevCourseMask = courseDayMaskByNormCode.get(eqClass.normCode);
    courseDayMaskByNormCode.set(
      eqClass.normCode,
      (prevCourseMask ?? 0) | eqClass.totalDayMask,
    );

    for (let d = 0; d < DAYS_OF_WEEK.length; d++) {
      const bit = DAY_BIT[DAYS_OF_WEEK[d]];
      if ((eqClass.totalDayMask & bit) === 0) continue;

      labCountsByDay[d] += eqClass.perDayLabCounts[d];
      contactMinutesByDay[d] += eqClass.perDayContactMinutes[d];
      if (eqClass.course.isAcademic) {
        academicUnitsByDay[d] += eqClass.course.units;
      }

      for (const slot of eqClass.timedSlots) {
        if ((slot.dayMask & bit) !== 0) {
          placedSlotsByDay[d].push(slot);
          addedSlotCounts[d] += 1;
        }
      }

      for (const labSlot of eqClass.perDayLabSlots[d]) {
        placedLabSlotsByDay[d].push(labSlot);
        addedLabCounts[d] += 1;
      }
    }

    return prevCourseMask;
  }

  function popClassState(
    eqClass: EquivalenceClass,
    prevCourseMask: number | undefined,
    addedSlotCounts: readonly number[],
    addedLabCounts: readonly number[],
  ): void {
    for (let d = 0; d < DAYS_OF_WEEK.length; d++) {
      const bit = DAY_BIT[DAYS_OF_WEEK[d]];
      if ((eqClass.totalDayMask & bit) === 0) continue;

      labCountsByDay[d] -= eqClass.perDayLabCounts[d];
      contactMinutesByDay[d] -= eqClass.perDayContactMinutes[d];
      if (eqClass.course.isAcademic) {
        academicUnitsByDay[d] -= eqClass.course.units;
      }

      if (addedSlotCounts[d] > 0) {
        placedSlotsByDay[d].length -= addedSlotCounts[d];
      }
      if (addedLabCounts[d] > 0) {
        placedLabSlotsByDay[d].length -= addedLabCounts[d];
      }
    }

    if (prevCourseMask === undefined) {
      courseDayMaskByNormCode.delete(eqClass.normCode);
    } else {
      courseDayMaskByNormCode.set(eqClass.normCode, prevCourseMask);
    }
  }

  function backtrackUnbounded(depth: number): void {
    if (truncated) return;

    recursiveSteps += 1;
    if (recursiveSteps > MAX_RECURSIVE_STEPS) {
      truncated = true;
      return;
    }

    if (depth === nCourses) {
      recordValidLeaf();
      return;
    }

    const item = mrvItems[depth];
    const classes = item.classes;

    for (let i = 0; i < classes.length; i++) {
      if (truncated) return;

      const eqClass = classes[i];
      if (!canPlace(eqClass)) continue;

      const addedSlotCounts = [0, 0, 0, 0, 0, 0];
      const addedLabCounts = [0, 0, 0, 0, 0, 0];
      const prevCourseMask = pushClassState(
        depth,
        eqClass,
        addedSlotCounts,
        addedLabCounts,
      );

      backtrackUnbounded(depth + 1);

      popClassState(eqClass, prevCourseMask, addedSlotCounts, addedLabCounts);
    }
  }

  if (!hasReference) {
    backtrackUnbounded(0);
  } else {
    // Similarity-bounded iterative-deepening search with forward checking.
    // Exploring exact change tiers k = baseForcedChanges .. maxPossibleChanges
    // prevents Mode A (lower-similarity subtree exhaustion) and Mode B (MRV depth trap).
    let baseForcedChanges = 0;
    const suffixMaxChanges = new Array<number>(nCourses + 1).fill(0);
    for (let i = nCourses - 1; i >= 0; i--) {
      const canChange = mrvItems[i].nonRefClasses.length > 0 ? 1 : 0;
      suffixMaxChanges[i] = suffixMaxChanges[i + 1] + canChange;
      if (mrvItems[i].refClass === undefined) {
        baseForcedChanges += 1;
      }
    }
    const maxPossibleChanges = suffixMaxChanges[0];

    function forwardCheck(nextDepth: number, remainingBudget: number): boolean {
      let minFutureChanges = 0;
      for (let j = nextDepth; j < nCourses; j++) {
        const futureItem = mrvItems[j];
        const refCls = futureItem.refClass;

        if (remainingBudget === 0) {
          if (refCls === undefined || !canPlace(refCls)) {
            return false;
          }
          continue;
        }

        if (refCls !== undefined && canPlace(refCls)) {
          continue;
        }

        // Reference class is unavailable or conflicts -> course j must change
        minFutureChanges += 1;
        if (minFutureChanges > remainingBudget) {
          return false;
        }

        let hasValidAlt = false;
        const nonRef = futureItem.nonRefClasses;
        for (let k = 0; k < nonRef.length; k++) {
          if (canPlace(nonRef[k])) {
            hasValidAlt = true;
            break;
          }
        }
        if (!hasValidAlt) {
          return false;
        }
      }
      return true;
    }

    function backtrackExactChanges(
      depth: number,
      changesSoFar: number,
      targetChanges: number,
    ): void {
      if (truncated) return;

      recursiveSteps += 1;
      if (recursiveSteps > MAX_RECURSIVE_STEPS) {
        truncated = true;
        return;
      }

      if (depth === nCourses) {
        if (changesSoFar === targetChanges) {
          recordValidLeaf();
        }
        return;
      }

      const item = mrvItems[depth];
      const remainingBudget = targetChanges - changesSoFar;

      // 1. Try keeping reference class (0 additional changes) if feasible
      if (
        item.refClass !== undefined &&
        changesSoFar + suffixMaxChanges[depth + 1] >= targetChanges &&
        canPlace(item.refClass)
      ) {
        const addedSlotCounts = [0, 0, 0, 0, 0, 0];
        const addedLabCounts = [0, 0, 0, 0, 0, 0];
        const prevCourseMask = pushClassState(
          depth,
          item.refClass,
          addedSlotCounts,
          addedLabCounts,
        );

        if (forwardCheck(depth + 1, remainingBudget)) {
          backtrackExactChanges(depth + 1, changesSoFar, targetChanges);
        }

        popClassState(
          item.refClass,
          prevCourseMask,
          addedSlotCounts,
          addedLabCounts,
        );
      }

      // 2. Try non-reference alternatives (+1 change) if budget allows
      if (remainingBudget > 0) {
        const nextChanges = changesSoFar + 1;
        const nextRemainingBudget = remainingBudget - 1;
        const nonRef = item.nonRefClasses;

        for (let i = 0; i < nonRef.length; i++) {
          if (truncated) return;

          const eqClass = nonRef[i];
          if (!canPlace(eqClass)) continue;

          const addedSlotCounts = [0, 0, 0, 0, 0, 0];
          const addedLabCounts = [0, 0, 0, 0, 0, 0];
          const prevCourseMask = pushClassState(
            depth,
            eqClass,
            addedSlotCounts,
            addedLabCounts,
          );

          if (forwardCheck(depth + 1, nextRemainingBudget)) {
            backtrackExactChanges(depth + 1, nextChanges, targetChanges);
          }

          popClassState(eqClass, prevCourseMask, addedSlotCounts, addedLabCounts);
        }
      }
    }

    for (
      let targetChanges = baseForcedChanges;
      targetChanges <= maxPossibleChanges && !truncated;
      targetChanges++
    ) {
      if (forwardCheck(0, targetChanges)) {
        backtrackExactChanges(0, 0, targetChanges);
      }
    }
  }

  const topCandidates = topHeap.toSortedArray();
  const schedules: GeneratedSchedule[] = topCandidates.map((cand) => {
    const bundles: EnrollableBundle[] = [];
    const equivalentAlternatives: Record<string, EnrollableBundle[]> = {};

    for (const eq of cand.orderedClasses) {
      bundles.push(eq.representative);
      if (eq.alternatives.length > 0) {
        equivalentAlternatives[eq.course.courseCode] = [...eq.alternatives];
      }
    }

    const warnings = computeScheduleWarnings(bundles, coursesByCode);
    const { similarityToReference, changedCoursesFromReference } =
      computeReferenceSimilarity(bundles, input.referenceBundles, nCourses);
    const { matchedRanks } = evaluatePriorityMatches(
      bundles,
      input.rules.priorityRules,
    );

    const schedule: GeneratedSchedule = {
      id: `sched-${cand.tieKey}`,
      bundles,
      equivalentAlternatives,
      score: cand.score,
      metrics: cand.metrics,
      warnings,
    };

    if (matchedRanks.length > 0) {
      schedule.matchedPriorityRanks = matchedRanks;
    }

    if (similarityToReference !== undefined) {
      schedule.similarityToReference = similarityToReference;
      schedule.changedCoursesFromReference = changedCoursesFromReference;
    }

    return schedule;
  });

  const diagnostics: RuleRelaxationSuggestion[] =
    totalValidFound === 0 && input.computeDiagnosticsOnEmpty
      ? computeRuleRelaxationDiagnostics(input, solveSchedulesCore)
      : [];

  return {
    schedules,
    totalValidFound,
    truncated,
    elapsedMs: Math.max(0, performance.now() - startMs),
    engine: 'typescript',
    diagnostics,
  };
}

export function findClosestReplacementsCore(
  input: SolverInput,
  failedBundleIds: string[],
): SolverOutput {
  const failedSet = new Set(failedBundleIds);
  const mergedExcluded = Array.from(
    new Set([...input.rules.excludedBundleIds, ...failedBundleIds]),
  );

  // Release locks pointing directly to a failed/closed bundle so replacements can be found,
  // while preserving locks on all unaffected courses.
  const nextLockedBundles: Record<string, string> = {};
  for (const [courseCode, bundleId] of Object.entries(input.rules.lockedBundles)) {
    if (!failedSet.has(bundleId)) {
      nextLockedBundles[courseCode] = bundleId;
    }
  }

  const nextInput: SolverInput = {
    ...input,
    rules: {
      ...input.rules,
      excludedBundleIds: mergedExcluded,
      lockedBundles: nextLockedBundles,
    },
  };

  const output = solveSchedulesCore(nextInput);

  if (output.schedules.length > 1) {
    output.schedules.sort((a, b) => {
      const simDiff =
        (b.similarityToReference ?? 0) - (a.similarityToReference ?? 0);
      if (simDiff !== 0) return simDiff;
      return b.score - a.score;
    });
  }

  return output;
}
