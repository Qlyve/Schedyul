import type { Course, GeneratedSchedule } from '../types/index.ts';
import { formatMinutes12h } from '../components/timeUtils.ts';

/**
 * Formats a clean, copy-paste-ready enrollment sheet for quick entry during registration.
 */
export function buildEnrollmentCodeList(
  schedule: GeneratedSchedule,
  coursesByCode: Record<string, Course> = {},
  planLabel = 'Active Schedule',
): string {
  const lines: string[] = [
    `Schedyul Enrollment Sheet — ${planLabel}`,
    `Units: ${schedule.metrics.academicUnits} Academic + ${schedule.metrics.nonAcademicUnits} Non-Academic`,
    `Free Days: ${schedule.metrics.freeDays.length > 0 ? schedule.metrics.freeDays.join(', ') : 'None'}`,
    '',
  ];

  const sortedBundles = [...schedule.bundles].sort((a, b) =>
    a.courseCode.localeCompare(b.courseCode),
  );

  for (const bundle of sortedBundles) {
    const course = coursesByCode[bundle.courseCode];
    const titleSuffix = course?.title ? ` — ${course.title}` : '';
    const activitySuffix = bundle.activity ? ` [${bundle.activity}]` : '';
    const consentTag = bundle.requiresConsent ? ' [CONSENT REQUIRED]' : '';
    const seatsTag = `(${bundle.availableSeats}/${bundle.maxSeats} open)`;

    lines.push(
      `• ${bundle.courseCode} | Section: ${bundle.displaySection}${activitySuffix}${consentTag} ${seatsTag}${titleSuffix}`,
    );

    if (bundle.hasTbaSlot && bundle.slots.every((s) => s.isTba)) {
      lines.push(`    TBA schedule · Room: ${bundle.components[0]?.facility || 'TBA'}`);
    } else {
      for (const slot of bundle.slots) {
        if (slot.isTba) {
          lines.push(`    ${slot.componentType} (${slot.sectionCode}): TBA · ${slot.facility || 'TBA'}`);
        } else {
          lines.push(
            `    ${slot.componentType} (${slot.sectionCode}): ${slot.days.join('/')} ${formatMinutes12h(
              slot.startMinutes,
            )}–${formatMinutes12h(slot.endMinutes)} · ${slot.facility || 'TBA'}`,
          );
        }
      }
    }
  }

  return lines.join('\n');
}
