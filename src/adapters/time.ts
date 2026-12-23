import { DAY_BIT, DAYS_OF_WEEK } from '../types/course.ts';
import type { ComponentType, DayOfWeek, MeetingSlot } from '../types/course.ts';
import type { RawClassBase } from '../types/raw.ts';

const TIME_12H_RE = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i;
const TIME_24H_RE = /^(\d{1,2}):(\d{2})(?::\d{2})?$/;

/**
 * Parses 12-hour ("07:00 AM", "12:30 PM") or fallback 24-hour ("13:30") time strings
 * into minutes from midnight (0..1439). Returns null for TBA, blanks, or invalid times.
 */
export function parseTime12hToMinutes(raw: string | null | undefined): number | null {
  if (raw == null) {
    return null;
  }

  const trimmed = raw.trim();
  if (
    trimmed === '' ||
    trimmed.toUpperCase() === 'TBA' ||
    trimmed === '-' ||
    trimmed === '--'
  ) {
    return null;
  }

  const match12 = TIME_12H_RE.exec(trimmed);
  if (match12) {
    const hours12 = Number.parseInt(match12[1], 10);
    const minutes = Number.parseInt(match12[2], 10);
    const meridiem = match12[3].toUpperCase();

    if (hours12 < 1 || hours12 > 12 || minutes < 0 || minutes > 59) {
      return null;
    }

    let hours24: number;
    if (meridiem === 'AM') {
      hours24 = hours12 === 12 ? 0 : hours12;
    } else {
      hours24 = hours12 === 12 ? 12 : hours12 + 12;
    }

    return hours24 * 60 + minutes;
  }

  const match24 = TIME_24H_RE.exec(trimmed);
  if (match24) {
    const hours24 = Number.parseInt(match24[1], 10);
    const minutes = Number.parseInt(match24[2], 10);

    if (hours24 < 0 || hours24 > 23 || minutes < 0 || minutes > 59) {
      return null;
    }

    return hours24 * 60 + minutes;
  }

  return null;
}

interface DayFlags {
  mon?: boolean;
  tue?: boolean;
  wed?: boolean;
  thu?: boolean;
  fri?: boolean;
  sat?: boolean;
}

function extractDaysAndMask(flags: DayFlags): { days: DayOfWeek[]; dayMask: number } {
  const days: DayOfWeek[] = [];
  let dayMask = 0;

  const flagValues: Record<DayOfWeek, boolean> = {
    MON: Boolean(flags.mon),
    TUE: Boolean(flags.tue),
    WED: Boolean(flags.wed),
    THU: Boolean(flags.thu),
    FRI: Boolean(flags.fri),
    SAT: Boolean(flags.sat),
  };

  for (const day of DAYS_OF_WEEK) {
    if (flagValues[day]) {
      days.push(day);
      dayMask |= DAY_BIT[day];
    }
  }

  return { days, dayMask };
}

function createTbaSlot(
  slotId: string,
  raw: RawClassBase,
  componentType: ComponentType,
  facility: string,
  isAcademicLab: boolean,
  rawStartTime = '',
  rawEndTime = '',
): MeetingSlot {
  return {
    slotId,
    classId: raw.id,
    sectionCode: (raw.section ?? '').trim(),
    componentType,
    dayMask: 0,
    days: [],
    startMinutes: null,
    endMinutes: null,
    rawStartTime,
    rawEndTime,
    facility,
    isTba: true,
    isAcademicLab,
  };
}

/**
 * Converts a raw class record's `class_dates` (or top-level day/time fallback) into
 * normalized Mon–Sat MeetingSlots. Guarantees TBA slots always have empty schedule fields.
 */
export function buildMeetingSlots(
  raw: RawClassBase,
  componentType: ComponentType,
  isAcademic: boolean,
): MeetingSlot[] {
  const facility = (raw.facility_id ?? '').trim() || 'TBA';
  const sectionCode = (raw.section ?? '').trim();
  const isAcademicLab = componentType === 'LAB' && isAcademic;

  if (Array.isArray(raw.class_dates) && raw.class_dates.length > 0) {
    return raw.class_dates.map((cd, index) => {
      const slotId = `${raw.id}-${cd.id ?? index}`;
      const rawStartTime = (cd.start_time ?? '').trim();
      const rawEndTime = (cd.end_time ?? '').trim();
      const startMinutes = parseTime12hToMinutes(rawStartTime);
      const endMinutes = parseTime12hToMinutes(rawEndTime);
      const { days, dayMask } = extractDaysAndMask(cd);

      if (
        dayMask === 0 ||
        startMinutes === null ||
        endMinutes === null ||
        endMinutes <= startMinutes
      ) {
        return createTbaSlot(
          slotId,
          raw,
          componentType,
          facility,
          isAcademicLab,
          rawStartTime,
          rawEndTime,
        );
      }

      return {
        slotId,
        classId: raw.id,
        sectionCode,
        componentType,
        dayMask,
        days,
        startMinutes,
        endMinutes,
        rawStartTime,
        rawEndTime,
        facility,
        isTba: false,
        isAcademicLab,
      };
    });
  }

  // Fallback to top-level day flags + start_time / end_time when class_dates is empty/absent.
  const rawStartTime = (raw.start_time ?? '').trim();
  const rawEndTime = (raw.end_time ?? '').trim();
  const startMinutes = parseTime12hToMinutes(rawStartTime);
  const endMinutes = parseTime12hToMinutes(rawEndTime);
  const { days, dayMask } = extractDaysAndMask(raw);

  if (
    dayMask !== 0 &&
    startMinutes !== null &&
    endMinutes !== null &&
    endMinutes > startMinutes
  ) {
    return [
      {
        slotId: `${raw.id}-0`,
        classId: raw.id,
        sectionCode,
        componentType,
        dayMask,
        days,
        startMinutes,
        endMinutes,
        rawStartTime,
        rawEndTime,
        facility,
        isTba: false,
        isAcademicLab,
      },
    ];
  }

  return [createTbaSlot(`${raw.id}-tba`, raw, componentType, facility, isAcademicLab)];
}

/**
 * Produces a deterministic canonical signature across all slots in a bundle so
 * time-identical sections (e.g. PE activities at the exact same slot) share an equivalence class.
 */
export function computeBundleTimeSignature(slots: readonly MeetingSlot[]): string {
  const tokens = slots.map((slot) => {
    const timePart = slot.isTba ? 'TBA' : `${slot.dayMask}:${slot.startMinutes}-${slot.endMinutes}`;
    return `${timePart}:${slot.componentType}:${slot.isAcademicLab ? 1 : 0}`;
  });
  tokens.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return tokens.join('|');
}
