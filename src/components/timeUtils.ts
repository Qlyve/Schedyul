import type { DayOfWeek } from '../types/index.ts';

export const DAY_LABELS: Readonly<Record<DayOfWeek, string>> = {
  MON: 'Mon',
  TUE: 'Tue',
  WED: 'Wed',
  THU: 'Thu',
  FRI: 'Fri',
  SAT: 'Sat',
};

export const DAY_FULL_LABELS: Readonly<Record<DayOfWeek, string>> = {
  MON: 'Monday',
  TUE: 'Tuesday',
  WED: 'Wednesday',
  THU: 'Thursday',
  FRI: 'Friday',
  SAT: 'Saturday',
};

/**
 * Formats minutes from midnight (0..1439) as 12-hour time (e.g., 420 -> "7:00 AM", 780 -> "1:00 PM").
 */
export function formatMinutes12h(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) {
    return 'TBA';
  }
  const clamped = Math.max(0, Math.min(1439, Math.round(minutes)));
  const hours24 = Math.floor(clamped / 60);
  const mins = clamped % 60;
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const minsStr = mins < 10 ? `0${mins}` : String(mins);
  return `${hours12}:${minsStr} ${period}`;
}

/**
 * Formats minutes from midnight as "HH:MM" 24-hour string for <input type="time"> or <select>.
 */
export function formatMinutes24h(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) {
    return '';
  }
  const clamped = Math.max(0, Math.min(1439, Math.round(minutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${h < 10 ? `0${h}` : h}:${m < 10 ? `0${m}` : m}`;
}

/**
 * Parses an HTML <input type="time"> "HH:MM" value into minutes from midnight, or null if empty.
 */
export function parseTime24hToMinutes(value: string): number | null {
  if (!value || !value.includes(':')) return null;
  const [hStr, mStr] = value.split(':');
  const h = Number.parseInt(hStr, 10);
  const m = Number.parseInt(mStr, 10);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

export function formatDurationMinutes(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '0m';
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}
