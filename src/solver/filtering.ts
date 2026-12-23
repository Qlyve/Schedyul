import type { Course, EnrollableBundle } from '../types/index.ts';
import type { NormalizedRules } from './normalize.ts';
import {
  getTimedSlots,
  normalizeActivity,
  normalizeCourseCode,
  normalizeInstructor,
} from './normalize.ts';

export function filterCourseBundles(
  course: Course,
  normRules: NormalizedRules,
): EnrollableBundle[] {
  const { rules } = normRules;
  const normCode = normalizeCourseCode(course.courseCode);
  const lockedBundleId = normRules.lockedBundles.get(normCode);
  const allowedActivitySet = normRules.allowedActivities.get(normCode);
  const avoidDayMask = normRules.courseDayAffinityAvoidMask.get(normCode) ?? 0;

  const surviving: EnrollableBundle[] = [];

  for (const bundle of course.bundles) {
    // 1. lockedBundles[courseCode]
    if (lockedBundleId !== undefined && bundle.bundleId !== lockedBundleId) {
      continue;
    }

    // 2. excludedBundleIds
    if (normRules.excludedBundleIds.has(bundle.bundleId)) {
      continue;
    }

    // 3. allowedActivities[courseCode]
    if (allowedActivitySet !== undefined) {
      if (bundle.activity === null) {
        continue;
      }
      if (!allowedActivitySet.has(normalizeActivity(bundle.activity))) {
        continue;
      }
    }

    // 4. excludeConsentRequired
    if (rules.excludeConsentRequired && bundle.requiresConsent) {
      continue;
    }

    // 5. excludeFullSections
    if (rules.excludeFullSections && (bundle.isFull || bundle.availableSeats <= 0)) {
      continue;
    }

    // 6. excludeTbaTimes
    if (rules.excludeTbaTimes && bundle.hasTbaSlot) {
      continue;
    }

    // 7. excludedInstructors
    if (normRules.excludedInstructors.size > 0) {
      let hasExcludedInstructor = false;
      for (const inst of bundle.instructors) {
        if (normRules.excludedInstructors.has(normalizeInstructor(inst))) {
          hasExcludedInstructor = true;
          break;
        }
      }
      if (hasExcludedInstructor) {
        continue;
      }
    }

    // 8-12. Timed-slot level checks
    const timedSlots = getTimedSlots(bundle);
    let slotRejected = false;

    for (const slot of timedSlots) {
      // 8. earliestStartMinutes / latestEndMinutes
      if (
        rules.earliestStartMinutes !== null &&
        slot.startMinutes < rules.earliestStartMinutes
      ) {
        slotRejected = true;
        break;
      }
      if (
        rules.latestEndMinutes !== null &&
        slot.endMinutes > rules.latestEndMinutes
      ) {
        slotRejected = true;
        break;
      }

      // 9. blockedDays
      if ((slot.dayMask & normRules.blockedDayMask) !== 0) {
        slotRejected = true;
        break;
      }

      // 10. blockedWindows
      for (const win of normRules.blockedWindows) {
        if (
          (win.dayMask & slot.dayMask) !== 0 &&
          slot.startMinutes < win.endMinutes &&
          win.startMinutes < slot.endMinutes
        ) {
          slotRejected = true;
          break;
        }
      }
      if (slotRejected) break;

      // 11. courseDayAffinityRules
      if ((slot.dayMask & avoidDayMask) !== 0) {
        slotRejected = true;
        break;
      }
    }

    if (slotRejected) {
      continue;
    }

    // 12. Internal self-conflict check (non-TBA slots overlapping on same day)
    let selfConflict = false;
    for (let i = 0; i < timedSlots.length; i++) {
      const a = timedSlots[i];
      for (let j = i + 1; j < timedSlots.length; j++) {
        const b = timedSlots[j];
        if (
          (a.dayMask & b.dayMask) !== 0 &&
          a.startMinutes < b.endMinutes &&
          b.startMinutes < a.endMinutes
        ) {
          selfConflict = true;
          break;
        }
      }
      if (selfConflict) break;
    }

    if (selfConflict) {
      continue;
    }

    surviving.push(bundle);
  }

  return surviving;
}
