import type { ComponentType, SectionComponent } from '../types/course.ts';
import type { RawClassBase, RawCourseInfo, RawRequisite } from '../types/raw.ts';
import { buildMeetingSlots } from './time.ts';

const IGNORED_REQUISITE_RE = /^(?:-+|none|n\/a)$/i;

/**
 * Normalizes a course code by trimming, collapsing internal whitespace, and uppercasing.
 * Example: " cs  101 " -> "CS 101"
 */
export function normalizeCourseCode(rawCode: string): string {
  return rawCode.trim().replace(/\s+/g, ' ').toUpperCase();
}

export function normalizeComponentType(rawType: string | null | undefined): ComponentType {
  const upper = (rawType ?? '').trim().toUpperCase();
  return upper || 'OTHER';
}

export function parseNumericUnits(units: string | number | null | undefined): number {
  const parsed = Number.parseFloat(String(units ?? ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Checks whether a class record (and optional course metadata) is active and not soft-deleted.
 */
export function isRecordActive(raw: RawClassBase, course?: RawCourseInfo | null): boolean {
  if (raw.status != null && raw.status.trim().toLowerCase() !== 'active') {
    return false;
  }
  if (raw.deleted_at != null && raw.deleted_at.trim() !== '') {
    return false;
  }
  if (course?.is_active === false) {
    return false;
  }
  return true;
}

/**
 * Extracts instructor display names. Respects `hide_faculty` by returning `[]`.
 */
export function extractInstructors(raw: RawClassBase): string[] {
  if (raw.hide_faculty === true || !Array.isArray(raw.faculties) || raw.faculties.length === 0) {
    return [];
  }

  const seen = new Set<string>();
  const instructors: string[] = [];

  for (const entry of raw.faculties) {
    let name = '';
    if (typeof entry === 'string') {
      name = entry.trim();
    } else if (entry && typeof entry === 'object') {
      name =
        entry.full_name?.trim() ||
        entry.name?.trim() ||
        [entry.first_name?.trim(), entry.last_name?.trim()].filter(Boolean).join(' ').trim();
    }

    if (name !== '' && !seen.has(name)) {
      seen.add(name);
      instructors.push(name);
    }
  }

  return instructors;
}

function cleanRequisiteText(text: string | null | undefined): string {
  if (text == null) {
    return '';
  }
  const trimmed = text.trim();
  if (trimmed === '' || IGNORED_REQUISITE_RE.test(trimmed)) {
    return '';
  }

  if (trimmed.includes(',') || trimmed.includes(';')) {
    const tokens = trimmed
      .split(/[,;]+/)
      .map((part) => part.trim())
      .filter((part) => part !== '' && !IGNORED_REQUISITE_RE.test(part));
    return tokens.join(', ');
  }

  return trimmed;
}

/**
 * Extracts deduplicated, non-blank prerequisite strings, stripping "-"/"--"/"none"/"n/a".
 */
export function extractPrerequisites(requisites?: RawRequisite[] | null): string[] {
  if (!Array.isArray(requisites) || requisites.length === 0) {
    return [];
  }

  const seen = new Set<string>();
  const results: string[] = [];

  for (const req of requisites) {
    if (!req || req.is_active === false) {
      continue;
    }

    const fromCourses = cleanRequisiteText(req.req_courses);
    const value = fromCourses !== '' ? fromCourses : cleanRequisiteText(req.description);

    if (value !== '' && !seen.has(value)) {
      seen.add(value);
      results.push(value);
    }
  }

  return results;
}

/**
 * Normalizes a single raw class (parent LEC, child LAB, or standalone class) into a SectionComponent.
 */
export function buildSectionComponent(raw: RawClassBase, isAcademic: boolean): SectionComponent {
  const componentType = normalizeComponentType(raw.type);
  const maxSeats = Math.max(0, raw.max_class_size ?? 0);
  const activeSeats = Math.max(0, raw.active_class_size ?? 0);
  const reservedSeats = Math.max(0, raw.reserved_count ?? 0);
  const availableSeats = Math.max(0, maxSeats - activeSeats - reservedSeats);
  const requiresConsent = Boolean(
    raw.consent && raw.consent.trim() !== '' && raw.consent.trim().toUpperCase() !== 'N',
  );
  const activityTrimmed = (raw.activity ?? '').trim();

  return {
    classId: raw.id,
    parentClassId: raw.parent_class_id ?? null,
    section: (raw.section ?? '').trim(),
    componentType,
    facility: (raw.facility_id ?? '').trim() || 'TBA',
    activity: activityTrimmed !== '' ? activityTrimmed : null,
    maxSeats,
    activeSeats,
    reservedSeats,
    availableSeats,
    requiresConsent,
    instructors: extractInstructors(raw),
    slots: buildMeetingSlots(raw, componentType, isAcademic),
  };
}
