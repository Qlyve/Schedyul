import type {
  Course,
  CourseCatalog,
  EnrollableBundle,
  ImportOptions,
  ImportReport,
  ParsedImportResult,
  SectionComponent,
} from '../types/course.ts';
import type {
  RawClassBase,
  RawClassRecord,
  RawImportPayload,
  RawPaginatedClassesPayload,
} from '../types/raw.ts';
import {
  buildSectionComponent,
  extractPrerequisites,
  isRecordActive,
  normalizeCourseCode,
  parseNumericUnits,
} from './normalize.ts';
import { computeBundleTimeSignature } from './time.ts';

function compareLex(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function deduplicateStrings(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    if (item !== '' && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

function cloneSectionComponent(comp: SectionComponent): SectionComponent {
  return {
    ...comp,
    instructors: [...comp.instructors],
    slots: comp.slots.map((slot) => ({ ...slot, days: [...slot.days] })),
  };
}

function cloneCourse(course: Course): Course {
  return {
    ...course,
    prerequisites: [...course.prerequisites],
    bundles: course.bundles.map((bundle) => ({
      ...bundle,
      components: bundle.components.map(cloneSectionComponent),
      slots: bundle.slots.map((slot) => ({ ...slot, days: [...slot.days] })),
      instructors: [...bundle.instructors],
    })),
    activities: [...course.activities],
  };
}

function buildBundleFromComponents(
  record: RawClassRecord,
  courseCode: string,
  components: SectionComponent[],
  parentClassId: number | null,
  displaySection: string,
): EnrollableBundle {
  const slots = components.flatMap((c) => c.slots);
  const instructors = deduplicateStrings(components.flatMap((c) => c.instructors));
  const availableSeats = Math.min(...components.map((c) => c.availableSeats));
  const maxSeats = Math.min(...components.map((c) => c.maxSeats));

  let activity: string | null = null;
  for (let i = components.length - 1; i >= 0; i -= 1) {
    if (components[i].activity !== null) {
      activity = components[i].activity;
      break;
    }
  }

  return {
    bundleId: String(record.id),
    courseId: record.course_id,
    courseCode,
    primaryClassId: record.id,
    parentClassId,
    displaySection,
    activity,
    components,
    slots,
    hasTbaSlot: slots.some((s) => s.isTba),
    requiresConsent: components.some((c) => c.requiresConsent),
    instructors,
    availableSeats,
    maxSeats,
    isFull: availableSeats <= 0,
    timeSignature: computeBundleTimeSignature(slots),
  };
}

function createCourseShell(record: RawClassRecord, courseCode: string): Course {
  const rawCourse = record.course;
  const parts = courseCode.split(' ');
  const fallbackSubject = parts[0] ?? '';
  const fallbackNumber = parts.slice(1).join(' ');

  return {
    courseId: rawCourse?.course_id ?? record.course_id,
    courseCode,
    title: (rawCourse?.title ?? '').trim(),
    description: (rawCourse?.description ?? '').trim(),
    subject: (rawCourse?.subject ?? '').trim() || fallbackSubject,
    courseNumber: (rawCourse?.course_number ?? '').trim() || fallbackNumber,
    units: parseNumericUnits(rawCourse?.units),
    isAcademic: rawCourse?.is_academic !== false,
    grading: (rawCourse?.grading ?? '').trim(),
    contactHoursRaw: (rawCourse?.contact_hours ?? '').trim(),
    isRepeatable: Boolean(rawCourse?.is_repeatable),
    isMultipleEnrollment: Boolean(rawCourse?.is_multiple_enrollment),
    acadOrg: (rawCourse?.acad_org ?? record.acad_org ?? '').trim(),
    acadGroup: (rawCourse?.acad_group ?? record.acad_group ?? '').trim(),
    prerequisites: extractPrerequisites(rawCourse?.requisites),
    bundles: [],
    activities: [],
  };
}

/**
 * Parses and validates a single raw import payload (JSON string or object) into a normalized
 * `RawPaginatedClassesPayload` envelope.
 */
export function parseRawImportPayload(
  payload: RawImportPayload | string,
): RawPaginatedClassesPayload {
  let parsed: unknown = payload;

  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    if (trimmed === '') {
      throw new Error('Import payload string is empty.');
    }
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`Invalid JSON in import payload: ${reason}`);
    }
  }

  if (parsed == null || typeof parsed !== 'object') {
    throw new Error('Import payload must be a JSON object or an array of class records.');
  }

  if (Array.isArray(parsed)) {
    return {
      data: parsed as RawClassRecord[],
    };
  }

  const record = parsed as Record<string, unknown>;
  if ('classes' in record && record.classes !== undefined) {
    if (record.classes == null || typeof record.classes !== 'object' || Array.isArray(record.classes)) {
      throw new Error('Import payload "classes" field must be an object containing a "data" array.');
    }
    const classesObj = record.classes as Record<string, unknown>;
    if (!Array.isArray(classesObj.data)) {
      throw new Error('Import payload "classes.data" must be an array of class records.');
    }
    return classesObj as unknown as RawPaginatedClassesPayload;
  }

  if ('data' in record) {
    if (!Array.isArray(record.data)) {
      throw new Error('Import payload "data" field must be an array of class records.');
    }
    return record as unknown as RawPaginatedClassesPayload;
  }

  throw new Error(
    'Unsupported import payload structure: expected { classes: { data: [...] } }, { data: [...] }, or RawClassRecord[].',
  );
}

/**
 * Merges one or more paginated raw class payloads into a deduplicated, normalized `CourseCatalog`.
 * Optionally reconciles incrementally onto an `existingCatalog`.
 */
export function mergeRawPages(
  payloads: readonly (RawImportPayload | string)[],
  options?: ImportOptions,
  existingCatalog?: CourseCatalog | null,
): ParsedImportResult {
  const warnings: string[] = [];
  const parsedPages = payloads.map((p) => parseRawImportPayload(p));
  const allRawRecords = parsedPages.flatMap((page) => page.data);

  const includeInactive = options?.includeInactive === true;
  const allowPrefixMatch = options?.allowPrefixMatch === true;
  const hasExplicitWatchlist = options?.watchlist !== undefined;
  const normalizedWatchlist = deduplicateStrings(
    (options?.watchlist ?? []).map((code) => normalizeCourseCode(code)).filter(Boolean),
  );
  const watchlistSet = new Set(normalizedWatchlist);

  // Index all raw records by id (first occurrence) so cross-record parent active status can be checked.
  const allRawById = new Map<number, RawClassRecord>();
  let incomingTermId: number | null = null;
  for (const rec of allRawRecords) {
    if (!allRawById.has(rec.id)) {
      allRawById.set(rec.id, rec);
    }
    if (incomingTermId === null && rec.term_id != null) {
      incomingTermId = rec.term_id;
    }
  }

  let skippedInactive = 0;
  let skippedByWatchlist = 0;
  let duplicatesMerged = 0;

  const activeRecords: RawClassRecord[] = [];
  const activeById = new Map<number, RawClassRecord>();

  for (const rec of allRawRecords) {
    let active = isRecordActive(rec, rec.course);
    if (active && rec.parent != null) {
      active = isRecordActive(rec.parent);
    } else if (active && rec.parent == null && rec.parent_class_id != null) {
      const parentRec = allRawById.get(rec.parent_class_id);
      if (parentRec && !isRecordActive(parentRec, parentRec.course)) {
        active = false;
      }
    }

    if (!includeInactive && !active) {
      skippedInactive += 1;
      continue;
    }

    activeRecords.push(rec);
    if (!activeById.has(rec.id)) {
      activeById.set(rec.id, rec);
    }
  }

  const matchedRecords: RawClassRecord[] = [];
  for (const rec of activeRecords) {
    const courseCode = normalizeCourseCode(rec.course_code || rec.course?.course_code || '');
    if (courseCode === '') {
      warnings.push(`Skipped class record ${rec.id} with empty course code.`);
      continue;
    }

    if (normalizedWatchlist.length > 0) {
      const matches = allowPrefixMatch
        ? normalizedWatchlist.some((token) => courseCode === token || courseCode.startsWith(token))
        : watchlistSet.has(courseCode);

      if (!matches) {
        skippedByWatchlist += 1;
        continue;
      }
    }

    matchedRecords.push(rec);
  }

  // Collect all referenced parent class IDs across incoming matched records and existing catalog bundles.
  const referencedParentIds = new Set<number>();
  for (const rec of matchedRecords) {
    const parentId = rec.parent_class_id ?? rec.parent?.id ?? null;
    if (parentId !== null) {
      referencedParentIds.add(parentId);
    }
  }

  const existingComponentByClassId = new Map<number, SectionComponent>();
  const courseMap = new Map<string, Course>();
  const bundleMapsByCourse = new Map<string, Map<string, EnrollableBundle>>();
  const seenBundleIds = new Set<string>();
  const seenInCurrentBatch = new Set<string>();

  if (existingCatalog) {
    for (const existingCourse of Object.values(existingCatalog.courses)) {
      for (const existingBundle of existingCourse.bundles) {
        if (existingBundle.parentClassId !== null) {
          referencedParentIds.add(existingBundle.parentClassId);
        }
        for (const comp of existingBundle.components) {
          if (!existingComponentByClassId.has(comp.classId)) {
            existingComponentByClassId.set(comp.classId, comp);
          }
        }
      }
    }

    for (const [code, existingCourse] of Object.entries(existingCatalog.courses)) {
      const cloned = cloneCourse(existingCourse);
      const bundleMap = new Map<string, EnrollableBundle>();
      for (const bundle of cloned.bundles) {
        // Reconcile stale standalone parent bundles when a child LAB references them.
        if (bundle.parentClassId === null && referencedParentIds.has(bundle.primaryClassId)) {
          continue;
        }
        bundleMap.set(bundle.bundleId, bundle);
        seenBundleIds.add(bundle.bundleId);
      }
      if (bundleMap.size > 0) {
        courseMap.set(code, cloned);
        bundleMapsByCourse.set(code, bundleMap);
      }
    }
  }

  for (const rec of matchedRecords) {
    const courseCode = normalizeCourseCode(rec.course_code || rec.course?.course_code || '');
    const explicitParentId = rec.parent_class_id ?? rec.parent?.id ?? null;

    // Exclude standalone parent LEC rows referenced by child LAB rows.
    if (rec.parent == null && explicitParentId === null && referencedParentIds.has(rec.id)) {
      continue;
    }

    const bundleKey = String(rec.id);
    if (seenInCurrentBatch.has(bundleKey)) {
      duplicatesMerged += 1;
      continue;
    }
    seenInCurrentBatch.add(bundleKey);

    if (seenBundleIds.has(bundleKey)) {
      duplicatesMerged += 1;
    }

    let course = courseMap.get(courseCode);
    let bundleMap = bundleMapsByCourse.get(courseCode);
    if (!course || !bundleMap) {
      course = createCourseShell(rec, courseCode);
      bundleMap = new Map<string, EnrollableBundle>();
      courseMap.set(courseCode, course);
      bundleMapsByCourse.set(courseCode, bundleMap);
    }

    const isAcademic = course.isAcademic;
    const childComponent = buildSectionComponent(rec, isAcademic);

    let bundle: EnrollableBundle;
    if (rec.parent != null || explicitParentId !== null) {
      let parentRaw: RawClassBase | null = rec.parent ?? null;
      if (parentRaw == null && explicitParentId !== null) {
        parentRaw = activeById.get(explicitParentId) ?? null;
      }

      let parentComponent: SectionComponent | null = null;
      if (parentRaw != null) {
        parentComponent = buildSectionComponent(parentRaw, isAcademic);
      } else if (explicitParentId !== null) {
        const existingParent = existingComponentByClassId.get(explicitParentId);
        parentComponent = existingParent ? cloneSectionComponent(existingParent) : null;
      }

      if (parentComponent != null) {
        const parentId = parentComponent.classId;
        const parentSec = parentComponent.section;
        const childSec = childComponent.section;
        const displaySection =
          parentSec !== '' && childSec.startsWith(parentSec)
            ? childSec
            : parentSec !== '' && childSec !== ''
              ? `${parentSec} / ${childSec}`
              : childSec || parentSec;

        bundle = buildBundleFromComponents(
          rec,
          courseCode,
          [parentComponent, childComponent],
          parentId,
          displaySection,
        );
      } else {
        warnings.push(
          `Missing parent class ${String(explicitParentId)} for ${courseCode} section ${childComponent.section || rec.id}; imported as standalone component.`,
        );
        bundle = buildBundleFromComponents(
          rec,
          courseCode,
          [childComponent],
          explicitParentId,
          childComponent.section,
        );
      }
    } else {
      bundle = buildBundleFromComponents(
        rec,
        courseCode,
        [childComponent],
        null,
        childComponent.section,
      );
    }

    seenBundleIds.add(bundle.bundleId);
    bundleMap.set(bundle.bundleId, bundle);
  }

  const courses: Record<string, Course> = {};
  let importedBundles = 0;

  const sortedCourseCodes = Array.from(courseMap.keys()).sort(compareLex);
  for (const code of sortedCourseCodes) {
    const course = courseMap.get(code)!;
    const bundleMap = bundleMapsByCourse.get(code)!;
    const bundles = Array.from(bundleMap.values()).sort((a, b) => {
      const secCmp = compareLex(a.displaySection, b.displaySection);
      return secCmp !== 0 ? secCmp : a.primaryClassId - b.primaryClassId;
    });

    if (bundles.length === 0) {
      continue;
    }

    const activitiesSet = new Set<string>();
    for (const bundle of bundles) {
      if (bundle.activity !== null && bundle.activity.trim() !== '') {
        activitiesSet.add(bundle.activity.trim());
      }
    }

    course.bundles = bundles;
    course.activities = Array.from(activitiesSet).sort(compareLex);
    courses[code] = course;
    importedBundles += bundles.length;
  }

  const persistedWatchlist = hasExplicitWatchlist
    ? normalizedWatchlist
    : [...(existingCatalog?.watchlist ?? [])];

  const catalog: CourseCatalog = {
    schemaVersion: 1,
    termId: incomingTermId ?? existingCatalog?.termId ?? null,
    updatedAt: new Date().toISOString(),
    courses,
    watchlist: persistedWatchlist,
  };

  const report: ImportReport = {
    pagesProcessed: parsedPages.length,
    totalRawRecords: allRawRecords.length,
    importedCourses: Object.keys(courses).length,
    importedBundles,
    duplicatesMerged,
    skippedInactive,
    skippedByWatchlist,
    warnings,
  };

  return { catalog, report };
}

/**
 * Primary alias for parsing and merging raw catalog payloads.
 */
export function parseAndMergeCatalog(
  payloads: readonly (RawImportPayload | string)[],
  options?: ImportOptions,
  existingCatalog?: CourseCatalog | null,
): ParsedImportResult {
  return mergeRawPages(payloads, options, existingCatalog);
}
