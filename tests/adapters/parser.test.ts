import { describe, it, expect } from 'vitest';
import {
  buildMeetingSlots,
  computeBundleTimeSignature,
  extractInstructors,
  extractPrerequisites,
  loadSampleCatalog,
  mergeRawPages,
  normalizeCourseCode,
  parseAndMergeCatalog,
  parseRawImportPayload,
  parseTime12hToMinutes,
} from '../../src/adapters/index.ts';
import { DAY_BIT } from '../../src/types/index.ts';
import type { RawClassRecord, RawImportPayload } from '../../src/types/index.ts';
import { MOCK_PAGE_1, MOCK_PAGE_2 } from '../fixtures/mockPaginatedPages.ts';

function makeRawRecord(overrides: Partial<RawClassRecord> = {}): RawClassRecord {
  const baseCourse = {
    course_id: 900,
    title: 'Synthetic Course',
    description: 'Synthetic description.',
    course_code: 'CS 201',
    units: '3',
    is_repeatable: false,
    is_active: true,
    is_multiple_enrollment: false,
    subject: 'CS',
    course_number: '201',
    contact_hours: '3 hrs',
    grading: 'GRD',
    acad_org: 'ICS',
    acad_group: 'CAS',
    is_academic: true,
    requisites: [],
    ...overrides.course,
  };

  return {
    id: 900001,
    course_id: baseCourse.course_id,
    term_id: 1262,
    parent_class_id: null,
    type: 'LEC',
    section: 'A',
    date: '',
    mon: false,
    tue: false,
    wed: false,
    thu: false,
    fri: false,
    sat: false,
    start_time: '',
    end_time: '',
    credit: '3',
    hours: '0',
    facility_id: 'MAIN 101',
    max_class_size: 30,
    active_class_size: 10,
    activity: '',
    acad_org: 'ICS',
    acad_group: 'CAS',
    reserved_count: 0,
    hide_faculty: true,
    consent: 'N',
    status: 'Active',
    deleted_at: null,
    course_code: baseCourse.course_code,
    class_dates: [],
    parent: null,
    faculties: [],
    ...overrides,
    course: baseCourse,
  };
}

describe('adapters/time & normalize', () => {
  it('parses 12-hour AM/PM and fallback 24-hour times to minutes from midnight', () => {
    expect(parseTime12hToMinutes('12:00 AM')).toBe(0);
    expect(parseTime12hToMinutes('12:30 AM')).toBe(30);
    expect(parseTime12hToMinutes('07:00 AM')).toBe(420);
    expect(parseTime12hToMinutes('12:00 PM')).toBe(720);
    expect(parseTime12hToMinutes('01:00 PM')).toBe(780);
    expect(parseTime12hToMinutes('04:00 PM')).toBe(960);
    expect(parseTime12hToMinutes('11:59 PM')).toBe(1439);
    expect(parseTime12hToMinutes(' 1:15 pm ')).toBe(795);
    expect(parseTime12hToMinutes('13:30')).toBe(810);
    expect(parseTime12hToMinutes('00:05')).toBe(5);
  });

  it('returns null for TBA, blank, out-of-range, or invalid time strings', () => {
    expect(parseTime12hToMinutes(null)).toBeNull();
    expect(parseTime12hToMinutes(undefined)).toBeNull();
    expect(parseTime12hToMinutes('')).toBeNull();
    expect(parseTime12hToMinutes('   ')).toBeNull();
    expect(parseTime12hToMinutes('TBA')).toBeNull();
    expect(parseTime12hToMinutes('tba')).toBeNull();
    expect(parseTime12hToMinutes('-')).toBeNull();
    expect(parseTime12hToMinutes('--')).toBeNull();
    expect(parseTime12hToMinutes('00:00 AM')).toBeNull();
    expect(parseTime12hToMinutes('13:00 PM')).toBeNull();
    expect(parseTime12hToMinutes('12:60 PM')).toBeNull();
    expect(parseTime12hToMinutes('24:00')).toBeNull();
    expect(parseTime12hToMinutes('not-a-time')).toBeNull();
  });

  it('normalizes course codes consistently', () => {
    expect(normalizeCourseCode(' cs  101 ')).toBe('CS 101');
    expect(normalizeCourseCode('phys\t\n10')).toBe('PHYS 10');
    expect(normalizeCourseCode('   ')).toBe('');
  });

  it('builds Mon-Sat bitmask slots and enforces the TBA invariant on empty or malformed slots', () => {
    // Valid Mon-Sat bitmask via class_dates
    const satClass = makeRawRecord({
      id: 9101,
      type: 'LAB',
      section: 'S-1L',
      class_dates: [
        {
          id: 1,
          class_id: 9101,
          mon: true,
          wed: true,
          fri: true,
          sat: true,
          start_time: '08:00 AM',
          end_time: '09:30 AM',
        },
      ],
    });
    const satSlots = buildMeetingSlots(satClass, 'LAB', true);
    expect(satSlots).toHaveLength(1);
    expect(satSlots[0].isTba).toBe(false);
    expect(satSlots[0].isAcademicLab).toBe(true);
    expect(satSlots[0].days).toEqual(['MON', 'WED', 'FRI', 'SAT']);
    expect(satSlots[0].dayMask).toBe(
      DAY_BIT.MON | DAY_BIT.WED | DAY_BIT.FRI | DAY_BIT.SAT,
    );
    expect(satSlots[0].startMinutes).toBe(480);
    expect(satSlots[0].endMinutes).toBe(570);

    // Fallback to top-level day flags when class_dates is empty
    const topLevelFallback = makeRawRecord({
      id: 9102,
      type: 'LEC',
      tue: true,
      thu: true,
      start_time: '01:00 PM',
      end_time: '02:30 PM',
      class_dates: [],
    });
    const fallbackSlots = buildMeetingSlots(topLevelFallback, 'LEC', true);
    expect(fallbackSlots).toHaveLength(1);
    expect(fallbackSlots[0].isTba).toBe(false);
    expect(fallbackSlots[0].days).toEqual(['TUE', 'THU']);
    expect(fallbackSlots[0].dayMask).toBe(DAY_BIT.TUE | DAY_BIT.THU);
    expect(fallbackSlots[0].startMinutes).toBe(780);
    expect(fallbackSlots[0].endMinutes).toBe(870);

    // Inverted times or zero dayMask MUST normalize to TBA invariant
    const malformed = makeRawRecord({
      id: 9103,
      type: 'LEC',
      class_dates: [
        {
          id: 1,
          mon: true,
          start_time: '04:00 PM',
          end_time: '02:00 PM', // inverted
        },
        {
          id: 2,
          mon: false,
          tue: false,
          wed: false,
          thu: false,
          fri: false,
          sat: false,
          start_time: '08:00 AM',
          end_time: '09:00 AM', // dayMask === 0
        },
      ],
    });
    const malformedSlots = buildMeetingSlots(malformed, 'LEC', true);
    expect(malformedSlots).toHaveLength(2);
    for (const slot of malformedSlots) {
      expect(slot.isTba).toBe(true);
      expect(slot.dayMask).toBe(0);
      expect(slot.days).toEqual([]);
      expect(slot.startMinutes).toBeNull();
      expect(slot.endMinutes).toBeNull();
    }
  });

  it('extracts faculty respecting hide_faculty and strips blank/"-" requisites', () => {
    const hidden = makeRawRecord({
      hide_faculty: true,
      faculties: [{ id: 1, full_name: 'Prof. Secret' }],
    });
    expect(extractInstructors(hidden)).toEqual([]);

    const visible = makeRawRecord({
      hide_faculty: false,
      faculties: [
        '  Prof. Grace Hopper  ',
        { full_name: 'Prof. Ada Lovelace' },
        { first_name: 'Alan', last_name: 'Turing' },
        { name: 'Prof. Ada Lovelace' }, // duplicate
        { full_name: '   ' },
      ],
    });
    expect(extractInstructors(visible)).toEqual([
      'Prof. Grace Hopper',
      'Prof. Ada Lovelace',
      'Alan Turing',
    ]);

    expect(
      extractPrerequisites([
        { req_courses: '-', req_type: '-' },
        { req_courses: '--', req_type: 'PREREQ' },
        { req_courses: 'none', description: 'N/A' },
        { req_courses: 'MATH 10', is_active: false },
        { req_courses: 'MATH 10, - , PHYS 1', is_active: true },
        { req_courses: 'MATH 10, PHYS 1', is_active: true }, // duplicate after cleaning
        { req_courses: '', description: 'Department placement exam' },
      ]),
    ).toEqual(['MATH 10, PHYS 1', 'Department placement exam']);
  });
});

describe('adapters/parser (parseRawImportPayload & mergeRawPages)', () => {
  it('accepts supported payload envelopes and rejects malformed JSON or structures', () => {
    const rec = makeRawRecord({ id: 1 });
    expect(parseRawImportPayload(JSON.stringify({ classes: { data: [rec] } })).data).toHaveLength(1);
    expect(parseRawImportPayload({ data: [rec] }).data).toHaveLength(1);
    expect(parseRawImportPayload([rec]).data).toHaveLength(1);

    expect(() => parseRawImportPayload('')).toThrow();
    expect(() => parseRawImportPayload('{not json')).toThrow(/Invalid JSON/i);
    expect(() => parseRawImportPayload('42')).toThrow();
    expect(() => parseRawImportPayload({ classes: 'bad' } as unknown as RawImportPayload)).toThrow();
    expect(() => parseRawImportPayload({ foo: 'bar' } as unknown as RawImportPayload)).toThrow();
  });

  it('parses MOCK_PAGE_1 + MOCK_PAGE_2 with bundling, deduplication, units, consent, faculty, and TBA invariants', () => {
    const result = parseAndMergeCatalog([MOCK_PAGE_1, MOCK_PAGE_2]);
    const { catalog, report } = result;

    expect(catalog.schemaVersion).toBe(1);
    expect(catalog.termId).toBe(1262);
    expect(report.pagesProcessed).toBe(2);
    expect(report.totalRawRecords).toBe(13);
    expect(report.duplicatesMerged).toBe(1); // 100101 duplicated on page 2
    expect(report.skippedInactive).toBe(1); // STAT 20 CANCELLED-1
    expect(report.skippedByWatchlist).toBe(0);
    expect(Object.keys(catalog.courses).sort()).toEqual([
      'CS 101',
      'HIST 99',
      'LANG 10',
      'PE 12',
      'PHYS 10',
      'STAT 20',
    ]);
    expect(report.importedCourses).toBe(6);
    expect(report.importedBundles).toBe(11);

    // CS 101: Linked LAB + embedded parent LEC -> 2 bundles, NO orphan standalone LEC
    const cs101 = catalog.courses['CS 101'];
    expect(cs101.units).toBe(3);
    expect(cs101.isAcademic).toBe(true);
    expect(cs101.prerequisites).toEqual([]); // '-' stripped
    expect(cs101.bundles).toHaveLength(2);
    for (const bundle of cs101.bundles) {
      expect(bundle.parentClassId).toBe(100100);
      expect(bundle.components.map((c) => c.componentType)).toEqual(['LEC', 'LAB']);
      expect(bundle.instructors).toEqual([]); // hide_faculty: true
    }
    expect(cs101.bundles.map((b) => b.displaySection)).toEqual(['G-1L', 'G-2L']);
    // G-1L seats: min(80 parent, 15 lab) = 15
    expect(cs101.bundles[0].availableSeats).toBe(15);
    expect(cs101.bundles[0].maxSeats).toBe(20);
    expect(cs101.bundles[0].isFull).toBe(false);

    // PHYS 10: Linked LAB + embedded parent LEC, prerequisite MATH 10, A-1L is full
    const phys10 = catalog.courses['PHYS 10'];
    expect(phys10.units).toBe(4);
    expect(phys10.isAcademic).toBe(true);
    expect(phys10.prerequisites).toEqual(['MATH 10']);
    expect(phys10.bundles).toHaveLength(2);
    const physA1L = phys10.bundles.find((b) => b.displaySection === 'A-1L')!;
    const physA2L = phys10.bundles.find((b) => b.displaySection === 'A-2L')!;
    expect(physA1L.isFull).toBe(true);
    expect(physA1L.availableSeats).toBe(0);
    expect(physA2L.isFull).toBe(false);
    expect(physA2L.availableSeats).toBe(15);

    // LANG 10: Standalone LECs, named faculty on D, consent on Z
    const lang10 = catalog.courses['LANG 10'];
    expect(lang10.units).toBe(3);
    expect(lang10.prerequisites).toEqual([]);
    expect(lang10.bundles).toHaveLength(2);
    const langD = lang10.bundles.find((b) => b.displaySection === 'D')!;
    const langZ = lang10.bundles.find((b) => b.displaySection === 'Z')!;
    expect(langD.instructors).toEqual(['Prof. Ada Lovelace']);
    expect(langD.requiresConsent).toBe(false);
    expect(langZ.instructors).toEqual([]);
    expect(langZ.requiresConsent).toBe(true);

    // PE 12: Non-academic standalone LABs with activity & equivalent timeSignature for AB1/AB10
    const pe12 = catalog.courses['PE 12'];
    expect(pe12.isAcademic).toBe(false);
    expect(pe12.units).toBe(2);
    expect(pe12.activities).toEqual([
      'CHESS FOR BEGINNERS',
      'PICKLEBALL',
      'SWIMMING (MALE)',
    ]);
    const peAb1 = pe12.bundles.find((b) => b.displaySection === 'AB1')!;
    const peAb10 = pe12.bundles.find((b) => b.displaySection === 'AB10')!;
    const peAb13 = pe12.bundles.find((b) => b.displaySection === 'AB13')!;
    expect(peAb1.activity).toBe('PICKLEBALL');
    expect(peAb10.activity).toBe('SWIMMING (MALE)');
    expect(peAb13.activity).toBe('CHESS FOR BEGINNERS');
    expect(peAb1.timeSignature).toBe(peAb10.timeSignature);
    expect(peAb1.timeSignature).not.toBe(peAb13.timeSignature);
    expect(peAb1.slots[0].isAcademicLab).toBe(false);

    // STAT 20: TBA schedule invariant, CANCELLED-1 excluded
    const stat20 = catalog.courses['STAT 20'];
    expect(stat20.bundles).toHaveLength(1);
    expect(stat20.bundles[0].displaySection).toBe('X');
    expect(stat20.bundles[0].hasTbaSlot).toBe(true);
    expect(stat20.bundles[0].slots[0]).toMatchObject({
      isTba: true,
      dayMask: 0,
      days: [],
      startMinutes: null,
      endMinutes: null,
    });
  });

  it('includes inactive/soft-deleted classes only when includeInactive is true', () => {
    const result = mergeRawPages([MOCK_PAGE_1, MOCK_PAGE_2], { includeInactive: true });
    expect(result.report.skippedInactive).toBe(0);
    const stat20 = result.catalog.courses['STAT 20'];
    expect(stat20.bundles.map((b) => b.displaySection)).toEqual(['CANCELLED-1', 'X']);
  });

  it('filters by exact watchlist and prefix watchlist', () => {
    const exact = mergeRawPages([MOCK_PAGE_1, MOCK_PAGE_2], {
      watchlist: ['  cs  101 ', 'pe 12'],
      allowPrefixMatch: false,
    });
    expect(exact.catalog.watchlist).toEqual(['CS 101', 'PE 12']);
    expect(Object.keys(exact.catalog.courses).sort()).toEqual(['CS 101', 'PE 12']);
    expect(exact.report.skippedByWatchlist).toBe(6); // 2 PHYS + 2 LANG + 1 STAT + 1 HIST

    const prefixed = mergeRawPages([MOCK_PAGE_1, MOCK_PAGE_2], {
      watchlist: ['cs', 'phys'],
      allowPrefixMatch: true,
    });
    expect(Object.keys(prefixed.catalog.courses).sort()).toEqual(['CS 101', 'PHYS 10']);
    expect(prefixed.report.skippedByWatchlist).toBe(7); // 2 LANG + 3 PE + 1 STAT + 1 HIST
  });

  it('resolves separate parent_class_id rows, warns on missing parent, and reconciles stale standalone parents on incremental merge', () => {
    const parentLec = makeRawRecord({
      id: 700100,
      course_id: 700,
      parent_class_id: null,
      type: 'LEC',
      section: 'B',
      course_code: 'CS 201',
      course: {
        course_id: 700,
        title: 'Data Structures',
        course_code: 'CS 201',
        units: '3',
        is_academic: true,
      },
      class_dates: [
        { mon: true, wed: true, start_time: '09:00 AM', end_time: '10:00 AM' },
      ],
      parent: null,
    });

    const childLab = makeRawRecord({
      id: 700101,
      course_id: 700,
      parent_class_id: 700100,
      type: 'LAB',
      section: '1L', // does not start with 'B' -> displaySection should be 'B / 1L'
      course_code: 'CS 201',
      course: {
        course_id: 700,
        title: 'Data Structures',
        course_code: 'CS 201',
        units: '3',
        is_academic: true,
      },
      class_dates: [
        { fri: true, start_time: '01:00 PM', end_time: '04:00 PM' },
      ],
      parent: null,
    });

    // Case A: Both separate rows in same batch -> bundled without orphan standalone LEC
    const sameBatch = mergeRawPages([[parentLec, childLab]]);
    const sameCourse = sameBatch.catalog.courses['CS 201'];
    expect(sameCourse.bundles).toHaveLength(1);
    expect(sameCourse.bundles[0].bundleId).toBe('700101');
    expect(sameCourse.bundles[0].parentClassId).toBe(700100);
    expect(sameCourse.bundles[0].displaySection).toBe('B / 1L');
    expect(sameCourse.bundles[0].components.map((c) => c.componentType)).toEqual(['LEC', 'LAB']);

    // Case B: Incremental merge where parent arrived in batch 1 and child arrives in batch 2
    const batch1 = mergeRawPages([[parentLec]], { watchlist: ['CS 201'] });
    expect(batch1.catalog.courses['CS 201'].bundles).toHaveLength(1);
    expect(batch1.catalog.courses['CS 201'].bundles[0].bundleId).toBe('700100');

    const batch2 = mergeRawPages([[childLab]], undefined, batch1.catalog);
    expect(batch2.catalog.watchlist).toEqual(['CS 201']); // preserved when omitted
    expect(batch2.catalog.courses['CS 201'].bundles).toHaveLength(1);
    expect(batch2.catalog.courses['CS 201'].bundles[0].bundleId).toBe('700101');
    expect(batch2.catalog.courses['CS 201'].bundles[0].components).toHaveLength(2);

    // Case C: Missing parent_class_id emits warning and falls back to standalone
    const orphanChild = makeRawRecord({
      id: 700102,
      course_id: 700,
      parent_class_id: 999999,
      type: 'LAB',
      section: 'B-2L',
      course_code: 'CS 201',
      parent: null,
    });
    const missingParentResult = mergeRawPages([[orphanChild]]);
    expect(missingParentResult.report.warnings).toHaveLength(1);
    expect(missingParentResult.report.warnings[0]).toMatch(/999999/);
    expect(missingParentResult.catalog.courses['CS 201'].bundles).toHaveLength(1);
    expect(missingParentResult.catalog.courses['CS 201'].bundles[0].parentClassId).toBe(999999);

    // Case D: 3-batch incremental merge (standalone LEC 700100 -> childLab1 700101 -> childLab2 700102)
    const childLab2 = makeRawRecord({
      id: 700102,
      course_id: 700,
      parent_class_id: 700100,
      type: 'LAB',
      section: '2L',
      course_code: 'CS 201',
      course: {
        course_id: 700,
        title: 'Data Structures',
        course_code: 'CS 201',
        units: '3',
        is_academic: true,
      },
      class_dates: [
        { sat: true, start_time: '01:00 PM', end_time: '04:00 PM' },
      ],
      parent: null,
    });

    const threeBatch1 = mergeRawPages([[parentLec]]);
    const threeBatch2 = mergeRawPages([[childLab]], undefined, threeBatch1.catalog);
    expect(threeBatch2.report.warnings).toEqual([]);
    const threeBatch3 = mergeRawPages([[childLab2]], undefined, threeBatch2.catalog);
    expect(threeBatch3.report.warnings).toEqual([]);

    const cs201After3 = threeBatch3.catalog.courses['CS 201'];
    expect(cs201After3.bundles).toHaveLength(2);
    const resolvedLab2 = cs201After3.bundles.find((b) => b.bundleId === '700102')!;
    expect(resolvedLab2).toBeDefined();
    expect(resolvedLab2.parentClassId).toBe(700100);
    expect(resolvedLab2.displaySection).toBe('B / 2L');
    expect(resolvedLab2.components).toHaveLength(2);
    expect(resolvedLab2.components.map((c) => c.componentType)).toEqual(['LEC', 'LAB']);
  });

  it('keeps academic LAB vs non-academic LAB timeSignatures distinct even at identical times', () => {
    const acSlots = buildMeetingSlots(
      makeRawRecord({
        id: 1,
        type: 'LAB',
        class_dates: [{ mon: true, start_time: '07:00 AM', end_time: '09:00 AM' }],
      }),
      'LAB',
      true,
    );
    const nonAcSlots = buildMeetingSlots(
      makeRawRecord({
        id: 2,
        type: 'LAB',
        class_dates: [{ mon: true, start_time: '07:00 AM', end_time: '09:00 AM' }],
      }),
      'LAB',
      false,
    );
    expect(computeBundleTimeSignature(acSlots)).not.toBe(
      computeBundleTimeSignature(nonAcSlots),
    );
  });

  it('loadSampleCatalog returns a valid synthetic catalog containing the 6 fixture courses', () => {
    const sample = loadSampleCatalog();
    expect(Object.keys(sample.catalog.courses).sort()).toEqual([
      'CS 101',
      'HIST 99',
      'LANG 10',
      'PE 12',
      'PHYS 10',
      'STAT 20',
    ]);
    expect(sample.report.importedCourses).toBe(6);
    expect(sample.report.importedBundles).toBe(11);
  });
});
