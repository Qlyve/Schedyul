import { ALL_DAYS_MASK, DAY_BIT } from '../types/index.ts';
import type {
  DayOfWeek,
  EnrollableBundle,
  MeetingSlot,
  RuleSet,
  SlotPriorityRule,
} from '../types/index.ts';

export interface TimedSlot extends MeetingSlot {
  startMinutes: number;
  endMinutes: number;
}

export interface NormalizedBlockedWindow {
  dayMask: number;
  startMinutes: number;
  endMinutes: number;
}

export interface NormalizedRules {
  lockedBundles: Map<string, string>;
  excludedBundleIds: Set<string>;
  allowedActivities: Map<string, Set<string>>;
  blockedDayMask: number;
  blockedWindows: NormalizedBlockedWindow[];
  excludedInstructors: Set<string>;
  preferredInstructors: Set<string>;
  courseDayAffinityAvoidMask: Map<string, number>;
  notSameDayMap: Map<string, Set<string>>;
  preferSameDayPairs: Array<[string, string]>;
  enabledPriorityRules: SlotPriorityRule[];
  rules: RuleSet;
}

export function normalizeCourseCode(rawCode: string): string {
  return rawCode.trim().replace(/\s+/g, ' ').toUpperCase();
}

export function normalizeInstructor(rawInstructor: string): string {
  return rawInstructor.trim().toLowerCase();
}

export function normalizeActivity(rawActivity: string): string {
  return rawActivity.trim().toUpperCase();
}

export function daysToMask(days: readonly DayOfWeek[]): number {
  let mask = 0;
  for (const day of days) {
    mask |= DAY_BIT[day];
  }
  return mask;
}

export function isTimedSlot(slot: MeetingSlot): slot is TimedSlot {
  return (
    !slot.isTba &&
    slot.dayMask !== 0 &&
    slot.startMinutes !== null &&
    slot.endMinutes !== null &&
    slot.endMinutes > slot.startMinutes
  );
}

export function getTimedSlots(bundle: EnrollableBundle): TimedSlot[] {
  const timed: TimedSlot[] = [];
  for (const slot of bundle.slots) {
    if (isTimedSlot(slot)) {
      timed.push(slot);
    }
  }
  return timed;
}

export function getBundleDayMask(bundle: EnrollableBundle): number {
  let mask = 0;
  for (const slot of bundle.slots) {
    if (isTimedSlot(slot)) {
      mask |= slot.dayMask;
    }
  }
  return mask;
}

export function normalizeRules(rules: RuleSet): NormalizedRules {
  const lockedBundles = new Map<string, string>();
  for (const [rawCode, bundleId] of Object.entries(rules.lockedBundles)) {
    const normCode = normalizeCourseCode(rawCode);
    if (normCode && bundleId) {
      lockedBundles.set(normCode, bundleId);
    }
  }

  const excludedBundleIds = new Set<string>(rules.excludedBundleIds);

  const allowedActivities = new Map<string, Set<string>>();
  for (const [rawCode, activities] of Object.entries(rules.allowedActivities)) {
    const normCode = normalizeCourseCode(rawCode);
    if (!normCode || !Array.isArray(activities) || activities.length === 0) {
      continue;
    }
    const set = new Set<string>();
    for (const act of activities) {
      const normAct = normalizeActivity(act);
      if (normAct) {
        set.add(normAct);
      }
    }
    if (set.size > 0) {
      allowedActivities.set(normCode, set);
    }
  }

  const blockedDayMask = daysToMask(rules.blockedDays);

  const blockedWindows: NormalizedBlockedWindow[] = [];
  for (const win of rules.blockedWindows) {
    if (!win.enabled) continue;
    const dayMask =
      win.days && win.days.length > 0 ? daysToMask(win.days) : ALL_DAYS_MASK;
    if (dayMask !== 0 && win.endMinutes > win.startMinutes) {
      blockedWindows.push({
        dayMask,
        startMinutes: win.startMinutes,
        endMinutes: win.endMinutes,
      });
    }
  }

  const excludedInstructors = new Set<string>();
  for (const inst of rules.excludedInstructors) {
    const norm = normalizeInstructor(inst);
    if (norm) excludedInstructors.add(norm);
  }

  const preferredInstructors = new Set<string>();
  for (const inst of rules.preferredInstructors) {
    const norm = normalizeInstructor(inst);
    if (norm) preferredInstructors.add(norm);
  }

  const courseDayAffinityAvoidMask = new Map<string, number>();
  for (const affinity of rules.courseDayAffinityRules) {
    if (!affinity.enabled || affinity.avoidDays.length === 0) continue;
    const normCode = normalizeCourseCode(affinity.courseCode);
    if (!normCode) continue;
    const prev = courseDayAffinityAvoidMask.get(normCode) ?? 0;
    courseDayAffinityAvoidMask.set(normCode, prev | daysToMask(affinity.avoidDays));
  }

  const notSameDayMap = new Map<string, Set<string>>();
  const preferSameDayPairs: Array<[string, string]> = [];
  for (const pair of rules.coursePairRules) {
    if (!pair.enabled) continue;
    const a = normalizeCourseCode(pair.courseA);
    const b = normalizeCourseCode(pair.courseB);
    if (!a || !b || a === b) continue;
    if (pair.mode === 'NOT_SAME_DAY') {
      let setA = notSameDayMap.get(a);
      if (!setA) {
        setA = new Set<string>();
        notSameDayMap.set(a, setA);
      }
      setA.add(b);

      let setB = notSameDayMap.get(b);
      if (!setB) {
        setB = new Set<string>();
        notSameDayMap.set(b, setB);
      }
      setB.add(a);
    } else if (pair.mode === 'PREFER_SAME_DAY') {
      preferSameDayPairs.push([a, b]);
    }
  }

  const enabledPriorityRules = (rules.priorityRules ?? []).filter((r) => r.enabled);

  return {
    lockedBundles,
    excludedBundleIds,
    allowedActivities,
    blockedDayMask,
    blockedWindows,
    excludedInstructors,
    preferredInstructors,
    courseDayAffinityAvoidMask,
    notSameDayMap,
    preferSameDayPairs,
    enabledPriorityRules,
    rules,
  };
}
