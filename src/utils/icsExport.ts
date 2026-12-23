import type { Course, DayOfWeek, GeneratedSchedule } from '../types/index.ts';

export interface IcsExportOptions {
  /** Calendar display name (e.g., "Schedyul - Plan A"). */
  calendarName?: string;
  /** Term start date as YYYY-MM-DD (defaults to next Monday). */
  termStartDate?: string;
  /** Number of recurring weeks (defaults to 16). */
  weeks?: number;
}

const ICS_DAY_CODE: Readonly<Record<DayOfWeek, string>> = {
  MON: 'MO',
  TUE: 'TU',
  WED: 'WE',
  THU: 'TH',
  FRI: 'FR',
  SAT: 'SA',
};

const JS_DAY_INDEX: Readonly<Record<DayOfWeek, number>> = {
  MON: 1,
  TUE: 2,
  WED: 3,
  THU: 4,
  FRI: 5,
  SAT: 6,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function formatIcsDate(date: Date): string {
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`;
}

function formatIcsDateTime(date: Date, minutesFromMidnight: number): string {
  const hrs = Math.floor(minutesFromMidnight / 60);
  const mins = minutesFromMidnight % 60;
  return `${formatIcsDate(date)}T${pad2(hrs)}${pad2(mins)}00`;
}

function resolveBaseDate(termStartDate?: string): Date {
  if (termStartDate && /^\d{4}-\d{2}-\d{2}$/.test(termStartDate)) {
    const [y, m, d] = termStartDate.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  const now = new Date();
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const jsDay = base.getDay(); // 0=Sun..6=Sat
  const daysUntilMonday = jsDay === 1 ? 0 : jsDay === 0 ? 1 : 8 - jsDay;
  base.setDate(base.getDate() + daysUntilMonday);
  return base;
}

function firstMatchingDayOnOrAfter(startDate: Date, days: DayOfWeek[]): Date {
  const targetJsDays = new Set(days.map((d) => JS_DAY_INDEX[d]));
  for (let offset = 0; offset < 7; offset += 1) {
    const candidate = new Date(startDate);
    candidate.setDate(startDate.getDate() + offset);
    if (targetJsDays.has(candidate.getDay())) {
      return candidate;
    }
  }
  return new Date(startDate);
}

/**
 * Generates an RFC 5545 .ics calendar string for a GeneratedSchedule.
 * Uses local floating timestamps so events import cleanly in the user's local timezone.
 */
export function buildScheduleIcs(
  schedule: GeneratedSchedule,
  coursesByCode: Record<string, Course> = {},
  options: IcsExportOptions = {},
): string {
  const calName = options.calendarName?.trim() || 'Schedyul Timetable';
  const weeks = Math.max(1, Math.min(52, options.weeks ?? 16));
  const startBase = resolveBaseDate(options.termStartDate);
  const untilDate = new Date(startBase);
  untilDate.setDate(startBase.getDate() + weeks * 7 - 1);
  const untilStamp = `${formatIcsDate(untilDate)}T235959`;

  const now = new Date();
  const dtstamp = `${now.getUTCFullYear()}${pad2(now.getUTCMonth() + 1)}${pad2(
    now.getUTCDate(),
  )}T${pad2(now.getUTCHours())}${pad2(now.getUTCMinutes())}${pad2(
    now.getUTCSeconds(),
  )}Z`;

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Schedyul//Offline Course Scheduler//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calName)}`,
  ];

  let eventIdx = 0;

  for (const bundle of schedule.bundles) {
    const course = coursesByCode[bundle.courseCode];
    const courseTitle = course?.title || '';
    const instructorText =
      bundle.instructors.length > 0 ? bundle.instructors.join(', ') : 'TBA';

    for (const slot of bundle.slots) {
      if (
        slot.isTba ||
        slot.days.length === 0 ||
        slot.startMinutes === null ||
        slot.endMinutes === null ||
        slot.endMinutes <= slot.startMinutes
      ) {
        continue;
      }

      eventIdx += 1;
      const firstDate = firstMatchingDayOnOrAfter(startBase, slot.days);
      const byDay = slot.days.map((d) => ICS_DAY_CODE[d]).join(',');

      const summaryParts = [
        bundle.courseCode,
        slot.sectionCode || bundle.displaySection,
        `(${slot.componentType})`,
      ];
      if (bundle.activity) {
        summaryParts.push(`- ${bundle.activity}`);
      }

      const descriptionLines: string[] = [];
      if (courseTitle) descriptionLines.push(`Course: ${courseTitle}`);
      descriptionLines.push(`Section: ${bundle.displaySection}`);
      if (bundle.activity) descriptionLines.push(`Activity: ${bundle.activity}`);
      descriptionLines.push(`Instructor: ${instructorText}`);
      if (bundle.requiresConsent) {
        descriptionLines.push('WARNING: Requires Consent of Instructor (COI)');
      }

      const uid = `schedyul-${bundle.primaryClassId}-${slot.slotId}-${eventIdx}@schedyul.local`;

      lines.push(
        'BEGIN:VEVENT',
        `UID:${escapeIcsText(uid)}`,
        `DTSTAMP:${dtstamp}`,
        `DTSTART:${formatIcsDateTime(firstDate, slot.startMinutes)}`,
        `DTEND:${formatIcsDateTime(firstDate, slot.endMinutes)}`,
        `RRULE:FREQ=WEEKLY;BYDAY=${byDay};UNTIL=${untilStamp}`,
        `SUMMARY:${escapeIcsText(summaryParts.join(' '))}`,
        `LOCATION:${escapeIcsText(slot.facility || 'TBA')}`,
        `DESCRIPTION:${escapeIcsText(descriptionLines.join('\n'))}`,
        'END:VEVENT',
      );
    }
  }

  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

export function downloadScheduleIcs(
  schedule: GeneratedSchedule,
  coursesByCode: Record<string, Course> = {},
  options: IcsExportOptions = {},
): void {
  const ics = buildScheduleIcs(schedule, coursesByCode, options);
  const slug = (options.calendarName || 'timetable')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `schedyul-${slug || 'timetable'}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
