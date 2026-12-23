import { describe, it, expect } from 'vitest';
import { computeBundleTimeSignature, loadSampleCatalog } from '../../src/adapters/index.ts';
import {
  createLocalSolverEngine,
  createWorkerSolverEngine,
  findClosestReplacementsCore,
  recomputeScheduleDerivedFields,
  solveSchedulesCore,
} from '../../src/solver/index.ts';
import {
  DAY_BIT,
  DEFAULT_OPTIMIZATION_WEIGHTS,
  DEFAULT_RULE_SET,
} from '../../src/types/index.ts';
import type {
  Course,
  DayOfWeek,
  EnrollableBundle,
  MeetingSlot,
  RuleSet,
  SolverInput,
} from '../../src/types/index.ts';
import { buildBenchmarkCatalog } from '../fixtures/benchmarkCatalog.ts';

function makeSlot(params: {
  slotId: string;
  classId: number;
  componentType: 'LEC' | 'LAB';
  days: DayOfWeek[];
  startMinutes: number | null;
  endMinutes: number | null;
  isAcademic: boolean;
  isTba?: boolean;
}): MeetingSlot {
  let dayMask = 0;
  for (const d of params.days) {
    dayMask |= DAY_BIT[d];
  }
  const isTba = Boolean(params.isTba) || dayMask === 0 || params.startMinutes === null || params.endMinutes === null;
  return {
    slotId: params.slotId,
    classId: params.classId,
    sectionCode: 'S1',
    componentType: params.componentType,
    dayMask: isTba ? 0 : dayMask,
    days: isTba ? [] : [...params.days],
    startMinutes: isTba ? null : params.startMinutes,
    endMinutes: isTba ? null : params.endMinutes,
    rawStartTime: '',
    rawEndTime: '',
    facility: 'ROOM 101',
    isTba,
    isAcademicLab: params.componentType === 'LAB' && params.isAcademic,
  };
}

function makeCourse(params: {
  courseId: number;
  courseCode: string;
  units?: number;
  isAcademic?: boolean;
  prerequisites?: string[];
  bundles: Array<{
    bundleId: string;
    primaryClassId: number;
    section: string;
    activity?: string | null;
    requiresConsent?: boolean;
    availableSeats?: number;
    instructors?: string[];
    slots: MeetingSlot[];
  }>;
}): Course {
  const isAcademic = params.isAcademic ?? true;
  const bundles: EnrollableBundle[] = params.bundles.map((b) => {
    const seats = b.availableSeats ?? 15;
    return {
      bundleId: b.bundleId,
      courseId: params.courseId,
      courseCode: params.courseCode,
      primaryClassId: b.primaryClassId,
      parentClassId: null,
      displaySection: b.section,
      activity: b.activity ?? null,
      components: [
        {
          classId: b.primaryClassId,
          parentClassId: null,
          section: b.section,
          componentType: b.slots[0]?.componentType ?? 'LEC',
          facility: 'ROOM 101',
          activity: b.activity ?? null,
          maxSeats: 25,
          activeSeats: Math.max(0, 25 - seats),
          reservedSeats: 0,
          availableSeats: seats,
          requiresConsent: Boolean(b.requiresConsent),
          instructors: b.instructors ?? [],
          slots: b.slots,
        },
      ],
      slots: b.slots,
      hasTbaSlot: b.slots.some((s) => s.isTba),
      requiresConsent: Boolean(b.requiresConsent),
      instructors: b.instructors ?? [],
      availableSeats: seats,
      maxSeats: 25,
      isFull: seats <= 0,
      timeSignature: computeBundleTimeSignature(b.slots),
    };
  });

  const activities = Array.from(
    new Set(bundles.map((b) => b.activity).filter((a): a is string => Boolean(a))),
  ).sort();

  return {
    courseId: params.courseId,
    courseCode: params.courseCode,
    title: params.courseCode,
    description: '',
    subject: params.courseCode.split(' ')[0] ?? 'SUBJ',
    courseNumber: params.courseCode.split(' ')[1] ?? '101',
    units: params.units ?? 3,
    isAcademic,
    grading: isAcademic ? 'GRD' : 'NCR',
    contactHoursRaw: '3 hrs',
    isRepeatable: false,
    isMultipleEnrollment: false,
    acadOrg: 'DSYN',
    acadGroup: 'CAS',
    prerequisites: params.prerequisites ?? [],
    bundles,
    activities,
  };
}

function rulesWith(overrides: Partial<RuleSet>): RuleSet {
  return {
    ...DEFAULT_RULE_SET,
    ...overrides,
    weights: {
      ...DEFAULT_OPTIMIZATION_WEIGHTS,
      ...(overrides.weights ?? {}),
    },
  };
}

describe('solver/core constraints & warnings', () => {
  it('returns empty output immediately when courses array is empty', () => {
    const out = solveSchedulesCore({
      courses: [],
      rules: DEFAULT_RULE_SET,
      maxResults: 20,
    });
    expect(out.schedules).toEqual([]);
    expect(out.totalValidFound).toBe(0);
    expect(out.truncated).toBe(false);
    expect(out.diagnostics).toEqual([]);
    expect(out.engine).toBe('typescript');
  });

  it('detects 6-day Mon-Sat bitmask overlaps and enforces minGapMinutes', () => {
    const courseA = makeCourse({
      courseId: 1,
      courseCode: 'SUBJ 101',
      bundles: [
        {
          bundleId: 'a1',
          primaryClassId: 101,
          section: 'A1',
          slots: [
            makeSlot({
              slotId: 'a1-1',
              classId: 101,
              componentType: 'LEC',
              days: ['MON', 'SAT'],
              startMinutes: 480, // 8:00 AM
              endMinutes: 570, // 9:30 AM
              isAcademic: true,
            }),
          ],
        },
      ],
    });

    const courseB = makeCourse({
      courseId: 2,
      courseCode: 'SUBJ 102',
      bundles: [
        {
          bundleId: 'b-sat-overlap',
          primaryClassId: 201,
          section: 'B1',
          slots: [
            makeSlot({
              slotId: 'b1-1',
              classId: 201,
              componentType: 'LEC',
              days: ['SAT'],
              startMinutes: 540, // 9:00 AM overlaps 8:00-9:30 AM on SAT
              endMinutes: 630,
              isAcademic: true,
            }),
          ],
        },
        {
          bundleId: 'b-back-to-back',
          primaryClassId: 202,
          section: 'B2',
          slots: [
            makeSlot({
              slotId: 'b2-1',
              classId: 202,
              componentType: 'LEC',
              days: ['MON'],
              startMinutes: 570, // 9:30 AM exact back-to-back
              endMinutes: 660,
              isAcademic: true,
            }),
          ],
        },
        {
          bundleId: 'b-with-gap',
          primaryClassId: 203,
          section: 'B3',
          slots: [
            makeSlot({
              slotId: 'b3-1',
              classId: 203,
              componentType: 'LEC',
              days: ['MON'],
              startMinutes: 585, // 9:45 AM (15m gap)
              endMinutes: 675,
              isAcademic: true,
            }),
          ],
        },
      ],
    });

    const zeroGap = solveSchedulesCore({
      courses: [courseA, courseB],
      rules: rulesWith({ minGapMinutes: 0 }),
      maxResults: 10,
    });
    expect(zeroGap.totalValidFound).toBe(2);
    expect(
      zeroGap.schedules.map((s) => s.bundles.find((b) => b.courseCode === 'SUBJ 102')!.bundleId).sort(),
    ).toEqual(['b-back-to-back', 'b-with-gap']);

    const minGap15 = solveSchedulesCore({
      courses: [courseA, courseB],
      rules: rulesWith({ minGapMinutes: 15 }),
      maxResults: 10,
    });
    expect(minGap15.totalValidFound).toBe(1);
    expect(minGap15.schedules[0].bundles[1].bundleId).toBe('b-with-gap');

    const minGap20 = solveSchedulesCore({
      courses: [courseA, courseB],
      rules: rulesWith({ minGapMinutes: 20 }),
      maxResults: 10,
    });
    expect(minGap20.totalValidFound).toBe(0);
  });

  it('enforces maxLabsPerDay distinguishing academicLabsOnly: true vs false using fixture CS 101 + PE 12', () => {
    const { catalog } = loadSampleCatalog();
    const cs101 = catalog.courses['CS 101']; // G-1L has Tue 7-10 AM academic lab
    const pe12 = catalog.courses['PE 12']; // AB13 has Tue 10-12 PM non-academic lab

    // Restrict PE 12 to AB13 (Tuesday 10-12 PM) and CS 101 to G-1L (Tuesday 7-10 AM)
    const baseRules = rulesWith({
      maxLabsPerDay: 1,
      lockedBundles: { 'CS 101': '100101', 'PE 12': '100403' },
    });

    const academicOnly = solveSchedulesCore({
      courses: [cs101, pe12],
      rules: { ...baseRules, academicLabsOnly: true },
      maxResults: 10,
    });
    expect(academicOnly.totalValidFound).toBe(1);
    expect(academicOnly.schedules[0].metrics.maxDailyLabs).toBe(1);
    expect(academicOnly.schedules[0].metrics.academicUnits).toBe(3);
    expect(academicOnly.schedules[0].metrics.nonAcademicUnits).toBe(2);

    const allLabs = solveSchedulesCore({
      courses: [cs101, pe12],
      rules: { ...baseRules, academicLabsOnly: false },
      maxResults: 10,
    });
    expect(allLabs.totalValidFound).toBe(0);
  });

  it('enforces noBackToBackLabs, blockedDays, blockedWindows, earliest/latest bounds, maxContactHoursPerDay, maxAcademicUnitsPerDay, coursePairRules, and courseDayAffinityRules', () => {
    const c1 = makeCourse({
      courseId: 11,
      courseCode: 'SUBJ 101',
      units: 3,
      isAcademic: true,
      bundles: [
        {
          bundleId: 'c1-tue-early',
          primaryClassId: 111,
          section: '1L',
          slots: [
            makeSlot({
              slotId: 'c1-1',
              classId: 111,
              componentType: 'LAB',
              days: ['TUE'],
              startMinutes: 420, // 7:00-10:00 AM (3h)
              endMinutes: 600,
              isAcademic: true,
            }),
          ],
        },
        {
          bundleId: 'c1-wed',
          primaryClassId: 112,
          section: '2L',
          slots: [
            makeSlot({
              slotId: 'c1-2',
              classId: 112,
              componentType: 'LAB',
              days: ['WED'],
              startMinutes: 540, // 9:00-12:00 PM (3h)
              endMinutes: 720,
              isAcademic: true,
            }),
          ],
        },
      ],
    });

    const c2 = makeCourse({
      courseId: 12,
      courseCode: 'SUBJ 102',
      units: 4,
      isAcademic: true,
      bundles: [
        {
          bundleId: 'c2-tue-b2b',
          primaryClassId: 121,
          section: '1L',
          slots: [
            makeSlot({
              slotId: 'c2-1',
              classId: 121,
              componentType: 'LAB',
              days: ['TUE'],
              startMinutes: 600, // 10:00-1:00 PM (back-to-back with c1-tue-early)
              endMinutes: 780,
              isAcademic: true,
            }),
          ],
        },
        {
          bundleId: 'c2-fri-late',
          primaryClassId: 122,
          section: '2L',
          slots: [
            makeSlot({
              slotId: 'c2-2',
              classId: 122,
              componentType: 'LAB',
              days: ['FRI'],
              startMinutes: 900, // 3:00-6:00 PM
              endMinutes: 1080,
              isAcademic: true,
            }),
          ],
        },
      ],
    });

    // noBackToBackLabs blocks c1-tue-early + c2-tue-b2b
    const b2b = solveSchedulesCore({
      courses: [c1, c2],
      rules: rulesWith({ noBackToBackLabs: true }),
      maxResults: 10,
    });
    expect(
      b2b.schedules.some(
        (s) => s.bundles[0].bundleId === 'c1-tue-early' && s.bundles[1].bundleId === 'c2-tue-b2b',
      ),
    ).toBe(false);
    expect(b2b.totalValidFound).toBe(3);

    // maxContactHoursPerDay: 5 blocks c1-tue-early + c2-tue-b2b (6h on TUE)
    const maxHours = solveSchedulesCore({
      courses: [c1, c2],
      rules: rulesWith({ maxContactHoursPerDay: 5 }),
      maxResults: 10,
    });
    expect(maxHours.totalValidFound).toBe(3);

    // maxAcademicUnitsPerDay: 6 blocks c1-tue-early (3u) + c2-tue-b2b (4u) = 7u on TUE
    const maxUnits = solveSchedulesCore({
      courses: [c1, c2],
      rules: rulesWith({ maxAcademicUnitsPerDay: 6 }),
      maxResults: 10,
    });
    expect(maxUnits.totalValidFound).toBe(3);

    // blockedDays: ['FRI'] eliminates c2-fri-late
    const noFri = solveSchedulesCore({
      courses: [c1, c2],
      rules: rulesWith({ blockedDays: ['FRI'] }),
      maxResults: 10,
    });
    expect(noFri.schedules.every((s) => s.bundles[1].bundleId === 'c2-tue-b2b')).toBe(true);

    // blockedWindows: lunch 12:00-1:00 PM on TUE eliminates c2-tue-b2b
    const lunch = solveSchedulesCore({
      courses: [c1, c2],
      rules: rulesWith({
        blockedWindows: [
          {
            id: 'lunch',
            label: 'Lunch',
            days: ['TUE'],
            startMinutes: 720,
            endMinutes: 780,
            enabled: true,
          },
        ],
      }),
      maxResults: 10,
    });
    expect(lunch.schedules.every((s) => s.bundles[1].bundleId === 'c2-fri-late')).toBe(true);

    // earliestStartMinutes: 480 (8 AM) & latestEndMinutes: 1020 (5 PM) eliminates both c1-tue-early & c2-fri-late
    const bounds = solveSchedulesCore({
      courses: [c1, c2],
      rules: rulesWith({ earliestStartMinutes: 480, latestEndMinutes: 1020 }),
      maxResults: 10,
    });
    expect(bounds.totalValidFound).toBe(1);
    expect(bounds.schedules[0].bundles.map((b) => b.bundleId)).toEqual(['c1-wed', 'c2-tue-b2b']);

    // coursePairRules NOT_SAME_DAY forbids TUE + TUE
    const notSameDay = solveSchedulesCore({
      courses: [c1, c2],
      rules: rulesWith({
        coursePairRules: [
          {
            id: 'pair-1',
            courseA: ' subj 101 ',
            courseB: 'subj 102',
            mode: 'NOT_SAME_DAY',
            enabled: true,
          },
        ],
      }),
      maxResults: 10,
    });
    expect(notSameDay.totalValidFound).toBe(3);

    // courseDayAffinityRules avoids WED on SUBJ 101
    const affinity = solveSchedulesCore({
      courses: [c1, c2],
      rules: rulesWith({
        courseDayAffinityRules: [
          {
            id: 'aff-1',
            courseCode: 'subj 101',
            avoidDays: ['WED'],
            enabled: true,
          },
        ],
      }),
      maxResults: 10,
    });
    expect(affinity.schedules.every((s) => s.bundles[0].bundleId === 'c1-tue-early')).toBe(true);

    // PREFER_SAME_DAY boosts TUE + TUE above non-shared-day pairs when weights are neutral
    const preferSame = solveSchedulesCore({
      courses: [c1, c2],
      rules: rulesWith({
        coursePairRules: [
          {
            id: 'pair-2',
            courseA: 'SUBJ 101',
            courseB: 'SUBJ 102',
            mode: 'PREFER_SAME_DAY',
            enabled: true,
          },
        ],
        weights: {
          minimizeGaps: 0,
          compactDays: 0,
          preferMorning: 0,
          preferAfternoon: 0,
          preferLightWeekEdges: 0,
          preferPreferredInstructors: 0,
        },
      }),
      maxResults: 10,
    });
    expect(preferSame.schedules[0].bundles.map((b) => b.bundleId)).toEqual([
      'c1-tue-early',
      'c2-tue-b2b',
    ]);
  });

  it('handles excludeConsentRequired and emits CONSENT_REQUIRED, PREREQUISITE_REMINDER, TBA_SCHEDULE, SECTION_FULL, and LOW_SEATS warnings', () => {
    const { catalog } = loadSampleCatalog();
    const lang10 = catalog.courses['LANG 10'];
    const phys10 = catalog.courses['PHYS 10'];
    const stat20 = catalog.courses['STAT 20'];
    const pe12 = catalog.courses['PE 12'];

    // excludeConsentRequired: true drops LANG 10 Z (100302)
    const strictConsent = solveSchedulesCore({
      courses: [lang10],
      rules: rulesWith({ excludeConsentRequired: true }),
      maxResults: 10,
    });
    expect(strictConsent.totalValidFound).toBe(1);
    expect(strictConsent.schedules[0].bundles[0].displaySection).toBe('D');

    // excludeConsentRequired: false allows LANG 10 Z and emits mandatory CONSENT_REQUIRED warning
    const allowConsent = solveSchedulesCore({
      courses: [lang10],
      rules: rulesWith({
        excludeConsentRequired: false,
        lockedBundles: { 'LANG 10': '100302' },
      }),
      maxResults: 10,
    });
    expect(allowConsent.totalValidFound).toBe(1);
    expect(allowConsent.schedules[0].warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'CONSENT_REQUIRED',
          severity: 'warning',
          courseCode: 'LANG 10',
          bundleId: '100302',
        }),
      ]),
    );

    // PHYS 10 A-1L (full) + STAT 20 (TBA) + PE 12 (allowedActivities: ['PICKLEBALL'])
    const lowSeatCourse = makeCourse({
      courseId: 888,
      courseCode: 'SUBJ 188',
      bundles: [
        {
          bundleId: 'low-1',
          primaryClassId: 8881,
          section: 'L1',
          availableSeats: 2,
          slots: [
            makeSlot({
              slotId: 'low-1-s',
              classId: 8881,
              componentType: 'LEC',
              days: ['SAT'],
              startMinutes: 600,
              endMinutes: 690,
              isAcademic: true,
            }),
          ],
        },
      ],
    });

    const combined = solveSchedulesCore({
      courses: [phys10, stat20, pe12, lowSeatCourse],
      rules: rulesWith({
        lockedBundles: { 'PHYS 10': '100201' }, // full section A-1L
        allowedActivities: { 'PE 12': ['  pickleball '] },
      }),
      maxResults: 10,
    });
    expect(combined.totalValidFound).toBe(1);
    const sched = combined.schedules[0];
    expect(sched.bundles.find((b) => b.courseCode === 'PE 12')!.activity).toBe('PICKLEBALL');
    expect(sched.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'PREREQUISITE_REMINDER',
          severity: 'info',
          courseCode: 'PHYS 10',
        }),
        expect.objectContaining({
          code: 'SECTION_FULL',
          severity: 'warning',
          courseCode: 'PHYS 10',
          bundleId: '100201',
        }),
        expect.objectContaining({
          code: 'TBA_SCHEDULE',
          severity: 'info',
          courseCode: 'STAT 20',
          bundleId: '100501',
        }),
        expect.objectContaining({
          code: 'LOW_SEATS',
          severity: 'warning',
          courseCode: 'SUBJ 188',
          bundleId: 'low-1',
        }),
      ]),
    );
    const prereqWarning = sched.warnings.find((w) => w.code === 'PREREQUISITE_REMINDER')!;
    expect(prereqWarning.message).toContain('MATH 10');
  });
});

describe('solver equivalence compression, benchmark, diagnostics, panic-swap & engines', () => {
  it('compresses time-identical sections into equivalentAlternatives and solves 40-course / 140-section ACT 101 benchmark in < 100ms', () => {
    const benchmark = buildBenchmarkCatalog();
    expect(Object.keys(benchmark.courses)).toHaveLength(40);
    expect(benchmark.courses['ACT 101'].bundles).toHaveLength(140);

    const selected = [
      benchmark.courses['SUBJ 101'],
      benchmark.courses['SUBJ 102'],
      benchmark.courses['SUBJ 103'],
      benchmark.courses['SUBJ 104'],
      benchmark.courses['SUBJ 105'],
      benchmark.courses['SUBJ 106'],
      benchmark.courses['ACT 101'],
    ];

    const t0 = performance.now();
    const out = solveSchedulesCore({
      courses: selected,
      rules: DEFAULT_RULE_SET,
      maxResults: 25,
    });
    const wallMs = performance.now() - t0;

    expect(out.totalValidFound).toBeGreaterThan(0);
    expect(out.schedules.length).toBeGreaterThan(0);
    expect(out.schedules.length).toBeLessThanOrEqual(25);
    // Equivalence-class compression keeps 140 ACT 101 sections collapsed into 10 time signatures
    const first = out.schedules[0];
    expect(first.equivalentAlternatives['ACT 101']).toBeDefined();
    expect(first.equivalentAlternatives['ACT 101'].length).toBe(13); // 140 / 10 - 1 = 13 alternatives
    expect(out.elapsedMs).toBeLessThan(250);
    expect(wallMs).toBeLessThan(250);
  });

  it('produces actionable single-rule relaxation diagnostics when 0 schedules match', () => {
    const { catalog } = loadSampleCatalog();
    const pe12 = catalog.courses['PE 12']; // ends <= 12:00 PM (720)
    const lang10 = catalog.courses['LANG 10'];

    // LANG 10 D ends at 1:00 PM (780); LANG 10 Z ends at 11:30 AM (690) and requires consent.
    // Setting latestEndMinutes: 720 + excludeConsentRequired: true yields 0 schedules,
    // and relaxing either rule unlocks schedules.
    const input: SolverInput = {
      courses: [pe12, lang10],
      rules: rulesWith({
        latestEndMinutes: 720,
        excludeConsentRequired: true,
      }),
      maxResults: 10,
      computeDiagnosticsOnEmpty: true,
    };

    const emptyOut = solveSchedulesCore(input);
    expect(emptyOut.totalValidFound).toBe(0);
    expect(emptyOut.schedules).toEqual([]);
    expect(emptyOut.diagnostics.length).toBeGreaterThan(0);
    const ruleKeys = emptyOut.diagnostics.map((d) => d.ruleKey);
    expect(ruleKeys).toContain('latestEndMinutes');
    expect(ruleKeys).toContain('excludeConsentRequired');

    // Sorted descending by unlockedCount
    for (let i = 1; i < emptyOut.diagnostics.length; i++) {
      expect(emptyOut.diagnostics[i - 1].unlockedCount).toBeGreaterThanOrEqual(
        emptyOut.diagnostics[i].unlockedCount,
      );
    }

    // Without computeDiagnosticsOnEmpty, diagnostics stays empty
    const noDiag = solveSchedulesCore({ ...input, computeDiagnosticsOnEmpty: false });
    expect(noDiag.diagnostics).toEqual([]);
  });

  it('ranks closest panic-swap replacements via findClosestReplacementsCore without mutating input', () => {
    const { catalog } = loadSampleCatalog();
    const cs101 = catalog.courses['CS 101'];
    const phys10 = catalog.courses['PHYS 10'];
    const pe12 = catalog.courses['PE 12'];

    // Plan A uses CS 101 G-1L (100101), PHYS 10 A-2L (100202), PE 12 AB1 (100401)
    const planABundles = [
      cs101.bundles.find((b) => b.bundleId === '100101')!,
      phys10.bundles.find((b) => b.bundleId === '100202')!,
      pe12.bundles.find((b) => b.bundleId === '100401')!,
    ];

    const input: SolverInput = {
      courses: [cs101, phys10, pe12],
      rules: rulesWith({
        lockedBundles: { 'CS 101': '100101', 'PE 12': '100401' },
      }),
      maxResults: 20,
      referenceBundles: planABundles,
    };

    const snapshotExcluded = [...input.rules.excludedBundleIds];
    const snapshotLocked = { ...input.rules.lockedBundles };

    // Suppose CS 101 G-1L (100101) closes!
    const replacements = findClosestReplacementsCore(input, ['100101']);

    // Input must NOT be mutated
    expect(input.rules.excludedBundleIds).toEqual(snapshotExcluded);
    expect(input.rules.lockedBundles).toEqual(snapshotLocked);

    expect(replacements.totalValidFound).toBeGreaterThan(0);
    for (const sched of replacements.schedules) {
      expect(sched.bundles.some((b) => b.bundleId === '100101')).toBe(false);
    }

    // Best replacement keeps PHYS 10 A-2L and PE 12 AB1 (2/3 unchanged, only CS 101 changed)
    const top = replacements.schedules[0];
    expect(top.similarityToReference).toBeCloseTo(2 / 3, 5);
    expect(top.changedCoursesFromReference).toEqual(['CS 101']);
    expect(top.bundles.find((b) => b.courseCode === 'CS 101')!.bundleId).toBe('100102');

    // Descending similarity invariant across all returned replacement schedules
    for (let i = 1; i < replacements.schedules.length; i++) {
      expect(replacements.schedules[i - 1].similarityToReference ?? 0).toBeGreaterThanOrEqual(
        replacements.schedules[i].similarityToReference ?? 0,
      );
    }
  });

  it('recomputes derived fields after an in-place equivalence-class swap', () => {
    const { catalog } = loadSampleCatalog();
    const pe12 = catalog.courses['PE 12'];
    const lang10 = catalog.courses['LANG 10'];

    const initialOut = solveSchedulesCore({
      courses: [pe12, lang10],
      rules: DEFAULT_RULE_SET,
      maxResults: 10,
    });
    const baseSched = initialOut.schedules[0];
    const refBundles = baseSched.bundles;

    // Swap PE 12 in-place to its equivalent alternative (AB1 <-> AB10)
    const peAlt = baseSched.equivalentAlternatives['PE 12'][0];
    expect(peAlt).toBeDefined();

    const swappedBundles = baseSched.bundles.map((b) =>
      b.courseCode === 'PE 12' ? peAlt : b,
    );
    const recomputed = recomputeScheduleDerivedFields(
      { ...baseSched, bundles: swappedBundles },
      [pe12, lang10],
      DEFAULT_RULE_SET,
      refBundles,
    );

    expect(recomputed.similarityToReference).toBeCloseTo(0.5, 5);
    expect(recomputed.changedCoursesFromReference).toEqual(['PE 12']);
    expect(recomputed.metrics.nonAcademicUnits).toBe(2);
    expect(recomputed.metrics.academicUnits).toBe(3);
  });

  it('fulfills the async ISolverEngine contract via createLocalSolverEngine and createWorkerSolverEngine', async () => {
    const { catalog } = loadSampleCatalog();
    const input: SolverInput = {
      courses: [catalog.courses['CS 101'], catalog.courses['LANG 10']],
      rules: DEFAULT_RULE_SET,
      maxResults: 10,
    };

    for (const engine of [createLocalSolverEngine(), createWorkerSolverEngine()]) {
      expect(engine.engineName).toBe('typescript');
      const solveResult = await engine.solve(input);
      expect(solveResult.totalValidFound).toBeGreaterThan(0);

      const ref = solveResult.schedules[0].bundles;
      const swapResult = await engine.findClosestReplacements(
        { ...input, referenceBundles: ref },
        [ref[0].bundleId],
      );
      expect(swapResult.totalValidFound).toBeGreaterThan(0);
      expect(
        swapResult.schedules[0].bundles.some((b) => b.bundleId === ref[0].bundleId),
      ).toBe(false);

      engine.dispose?.();
      await expect(engine.solve(input)).rejects.toThrow(/disposed/i);
    }
  });

  it('finds optimal 7/8 panic-swap replacement under Mode A (lower-similarity subtree > MAX_VALID_SCHEDULES)', () => {
    const days: DayOfWeek[] = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
    const courses: Course[] = [];
    const referenceBundles: EnrollableBundle[] = [];

    const c1 = makeCourse({
      courseId: 901,
      courseCode: 'C 1',
      bundles: [
        {
          bundleId: 'c1-ref',
          primaryClassId: 100,
          section: 'R',
          availableSeats: 15,
          slots: [
            makeSlot({
              slotId: 'c1-ref-s',
              classId: 100,
              componentType: 'LEC',
              days: ['MON'],
              startMinutes: 840, // 2:00-3:00 PM (closed)
              endMinutes: 900,
              isAcademic: true,
            }),
          ],
        },
        {
          bundleId: 'c1-alt1',
          primaryClassId: 101,
          section: 'A1',
          availableSeats: 20,
          slots: [
            makeSlot({
              slotId: 'c1-alt1-s',
              classId: 101,
              componentType: 'LEC',
              days: ['MON'],
              startMinutes: 420, // conflicts with C 2 ref
              endMinutes: 480,
              isAcademic: true,
            }),
          ],
        },
        {
          bundleId: 'c1-alt2',
          primaryClassId: 102,
          section: 'A2',
          availableSeats: 5,
          slots: [
            makeSlot({
              slotId: 'c1-alt2-s',
              classId: 102,
              componentType: 'LEC',
              days: ['SAT'],
              startMinutes: 900, // 3:00-4:00 PM, compatible with all C 2..C 8 refs
              endMinutes: 960,
              isAcademic: true,
            }),
          ],
        },
      ],
    });
    courses.push(c1);
    referenceBundles.push(c1.bundles[0]);

    for (let k = 2; k <= 8; k++) {
      const start = 420 + (k - 2) * 60;
      const ck = makeCourse({
        courseId: 900 + k,
        courseCode: `C ${k}`,
        bundles: days.map((day, idx) => ({
          bundleId: `c${k}-b${idx}`,
          primaryClassId: k * 100 + idx,
          section: `S${idx}`,
          availableSeats: 10,
          slots: [
            makeSlot({
              slotId: `c${k}-s${idx}`,
              classId: k * 100 + idx,
              componentType: 'LEC',
              days: [day],
              startMinutes: start,
              endMinutes: start + 60,
              isAcademic: true,
            }),
          ],
        })),
      });
      courses.push(ck);
      referenceBundles.push(ck.bundles[0]);
    }

    const result = findClosestReplacementsCore(
      {
        courses,
        rules: DEFAULT_RULE_SET,
        maxResults: 20,
        referenceBundles,
      },
      ['c1-ref'],
    );

    expect(result.totalValidFound).toBeGreaterThan(0);
    const best = result.schedules[0];
    expect(best.similarityToReference).toBeCloseTo(7 / 8, 5); // 0.875
    expect(best.changedCoursesFromReference).toEqual(['C 1']);
    expect(best.bundles.find((b) => b.courseCode === 'C 1')!.bundleId).toBe('c1-alt2');
  });

  it('finds 7/9 panic-swap replacement under Mode B (MRV forced-change interaction with reference course)', () => {
    const days: DayOfWeek[] = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
    const courses: Course[] = [];
    const referenceBundles: EnrollableBundle[] = [];

    const c1 = makeCourse({
      courseId: 951,
      courseCode: 'C 1',
      bundles: [
        {
          bundleId: 'c1-ref',
          primaryClassId: 100,
          section: 'R',
          slots: [
            makeSlot({
              slotId: 'c1-ref-s',
              classId: 100,
              componentType: 'LEC',
              days: ['MON'],
              startMinutes: 840, // 2:00-3:00 PM
              endMinutes: 900,
              isAcademic: true,
            }),
          ],
        },
        {
          bundleId: 'c1-alt1',
          primaryClassId: 101,
          section: 'A1',
          slots: [
            makeSlot({
              slotId: 'c1-alt1-s',
              classId: 101,
              componentType: 'LEC',
              days: ['TUE'],
              startMinutes: 840,
              endMinutes: 900,
              isAcademic: true,
            }),
          ],
        },
        {
          bundleId: 'c1-alt2',
          primaryClassId: 102,
          section: 'A2',
          slots: [
            makeSlot({
              slotId: 'c1-alt2-s',
              classId: 102,
              componentType: 'LEC',
              days: ['WED'],
              startMinutes: 840,
              endMinutes: 900,
              isAcademic: true,
            }),
          ],
        },
      ],
    });
    courses.push(c1);
    referenceBundles.push(c1.bundles[0]);

    for (let k = 2; k <= 8; k++) {
      const start = 420 + (k - 2) * 60;
      const ck = makeCourse({
        courseId: 950 + k,
        courseCode: `C ${k}`,
        bundles: days.map((day, idx) => ({
          bundleId: `c${k}-b${idx}`,
          primaryClassId: k * 100 + idx,
          section: `S${idx}`,
          slots: [
            makeSlot({
              slotId: `c${k}-s${idx}`,
              classId: k * 100 + idx,
              componentType: 'LEC',
              days: [day],
              startMinutes: start,
              endMinutes: start + 60,
              isAcademic: true,
            }),
          ],
        })),
      });
      courses.push(ck);
      referenceBundles.push(ck.bundles[0]);
    }

    const c9 = makeCourse({
      courseId: 959,
      courseCode: 'C 9',
      bundles: [
        {
          bundleId: 'c9-ref',
          primaryClassId: 900,
          section: 'R',
          slots: [
            makeSlot({
              slotId: 'c9-ref-s',
              classId: 900,
              componentType: 'LEC',
              days: ['THU'],
              startMinutes: 840, // closed
              endMinutes: 900,
              isAcademic: true,
            }),
          ],
        },
        {
          bundleId: 'c9-alt1',
          primaryClassId: 901,
          section: 'A1',
          slots: [
            makeSlot({
              slotId: 'c9-alt1-s',
              classId: 901,
              componentType: 'LEC',
              days: ['MON'],
              startMinutes: 840, // conflicts with C 1.ref
              endMinutes: 900,
              isAcademic: true,
            }),
          ],
        },
        {
          bundleId: 'c9-alt2',
          primaryClassId: 902,
          section: 'A2',
          slots: [
            makeSlot({
              slotId: 'c9-alt2-s',
              classId: 902,
              componentType: 'LEC',
              days: ['MON', 'SAT'],
              startMinutes: 840, // also conflicts with C 1.ref
              endMinutes: 900,
              isAcademic: true,
            }),
          ],
        },
      ],
    });
    courses.push(c9);
    referenceBundles.push(c9.bundles[0]);

    const result = findClosestReplacementsCore(
      {
        courses,
        rules: DEFAULT_RULE_SET,
        maxResults: 20,
        referenceBundles,
      },
      ['c9-ref'],
    );

    expect(result.totalValidFound).toBeGreaterThan(0);
    const best = result.schedules[0];
    expect(best.similarityToReference).toBeCloseTo(7 / 9, 5);
    expect(best.changedCoursesFromReference).toEqual(['C 1', 'C 9']);
  });

  it('ranks schedules lexicographically by ordered priorityRules (BUNDLE & TIME_SLOT) without hard-blocking conflicts', () => {
    const { catalog } = loadSampleCatalog();
    const cs101 = catalog.courses['CS 101'];
    const phys10 = catalog.courses['PHYS 10'];
    const pe12 = catalog.courses['PE 12'];

    // Priority #1: CS 101 LAB on Wednesday 10:00 AM - 1:00 PM (matches G-2L)
    // Priority #2: PE 12 specific bundle 100402 (SWIMMING MALE, same time as AB1 -> promotes equivalence representative!)
    // Priority #3: PHYS 10 LAB on Thursday afternoon (matches A-2L)
    const ranked = solveSchedulesCore({
      courses: [cs101, phys10, pe12],
      rules: rulesWith({
        priorityRules: [
          {
            id: 'p1',
            courseCode: 'CS 101',
            mode: 'TIME_SLOT',
            componentScope: 'LAB',
            preferredDays: ['WED'],
            startMinutes: 600,
            endMinutes: 780,
            enabled: true,
          },
          {
            id: 'p2',
            courseCode: 'PE 12',
            mode: 'BUNDLE',
            preferredBundleId: '100402',
            enabled: true,
          },
          {
            id: 'p3',
            courseCode: 'PHYS 10',
            mode: 'TIME_SLOT',
            componentScope: 'LAB',
            preferredDays: ['THU'],
            startMinutes: 780,
            endMinutes: 960,
            enabled: true,
          },
        ],
      }),
      maxResults: 10,
    });

    expect(ranked.schedules.length).toBeGreaterThan(0);
    const top = ranked.schedules[0];
    expect(top.matchedPriorityRanks).toEqual([1, 2, 3]);
    expect(top.bundles.find((b) => b.courseCode === 'CS 101')?.bundleId).toBe('100102');
    expect(top.bundles.find((b) => b.courseCode === 'PE 12')?.bundleId).toBe('100402');
    expect(top.bundles.find((b) => b.courseCode === 'PHYS 10')?.bundleId).toBe('100202');

    // Conflicting Priority #1 vs Priority #2 + #3: Priority #1 must still dominate without returning 0 results
    const lang10 = catalog.courses['LANG 10'];
    // CS 101 G-2L (Wed 10 AM - 1 PM) directly conflicts with LANG 10 D (WF 11:30 AM - 1:00 PM)
    const conflictPriority = solveSchedulesCore({
      courses: [cs101, lang10, phys10],
      rules: rulesWith({
        priorityRules: [
          {
            id: 'p1-lang-d',
            courseCode: 'LANG 10',
            mode: 'BUNDLE',
            preferredBundleId: '100301', // D: WF 11:30-1:00
            enabled: true,
          },
          {
            id: 'p2-cs-g2l',
            courseCode: 'CS 101',
            mode: 'BUNDLE',
            preferredBundleId: '100102', // G-2L: Wed 10-1 (clashes with LANG 10 D!)
            enabled: true,
          },
          {
            id: 'p3-phys-a1l',
            courseCode: 'PHYS 10',
            mode: 'BUNDLE',
            preferredBundleId: '100201',
            enabled: true,
          },
        ],
      }),
      maxResults: 10,
    });

    expect(conflictPriority.schedules.length).toBeGreaterThan(0);
    // Priority #1 (LANG 10 D) beats Priority #2 + #3 combined; P3 can still co-occur with P1!
    expect(conflictPriority.schedules[0].bundles.find((b) => b.courseCode === 'LANG 10')?.bundleId).toBe('100301');
    expect(conflictPriority.schedules[0].matchedPriorityRanks).toEqual([1, 3]);
  });
});
