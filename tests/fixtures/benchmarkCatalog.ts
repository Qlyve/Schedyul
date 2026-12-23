import { computeBundleTimeSignature } from '../../src/adapters/index.ts';
import { DAY_BIT } from '../../src/types/index.ts';
import type {
  Course,
  CourseCatalog,
  DayOfWeek,
  EnrollableBundle,
  MeetingSlot,
} from '../../src/types/index.ts';

const DAY_PATTERNS: ReadonlyArray<{ days: DayOfWeek[]; mask: number }> = [
  { days: ['MON', 'WED'], mask: DAY_BIT.MON | DAY_BIT.WED },
  { days: ['TUE', 'THU'], mask: DAY_BIT.TUE | DAY_BIT.THU },
  { days: ['WED', 'FRI'], mask: DAY_BIT.WED | DAY_BIT.FRI },
  { days: ['MON', 'FRI'], mask: DAY_BIT.MON | DAY_BIT.FRI },
  { days: ['TUE'], mask: DAY_BIT.TUE },
  { days: ['THU'], mask: DAY_BIT.THU },
  { days: ['SAT'], mask: DAY_BIT.SAT },
];

const TIME_SLOTS: ReadonlyArray<{ start: number; end: number; rawStart: string; rawEnd: string }> = [
  { start: 420, end: 510, rawStart: '07:00 AM', rawEnd: '08:30 AM' },
  { start: 510, end: 600, rawStart: '08:30 AM', rawEnd: '10:00 AM' },
  { start: 600, end: 690, rawStart: '10:00 AM', rawEnd: '11:30 AM' },
  { start: 690, end: 780, rawStart: '11:30 AM', rawEnd: '01:00 PM' },
  { start: 780, end: 870, rawStart: '01:00 PM', rawEnd: '02:30 PM' },
  { start: 870, end: 960, rawStart: '02:30 PM', rawEnd: '04:00 PM' },
  { start: 960, end: 1050, rawStart: '04:00 PM', rawEnd: '05:30 PM' },
];

const ACT_ACTIVITIES = [
  'ARCHERY',
  'BADMINTON',
  'BASKETBALL',
  'CHESS',
  'FENCING',
  'FUTSAL',
  'PILATES',
  'ROWING',
  'SWIMMING',
  'TABLE TENNIS',
  'TENNIS',
  'VOLLEYBALL',
  'WEIGHT TRAINING',
  'YOGA',
] as const;

function makeBenchmarkBundle(params: {
  bundleId: string;
  courseId: number;
  courseCode: string;
  primaryClassId: number;
  section: string;
  activity: string | null;
  isAcademic: boolean;
  componentType: 'LEC' | 'LAB';
  days: DayOfWeek[];
  dayMask: number;
  startMinutes: number;
  endMinutes: number;
  rawStartTime: string;
  rawEndTime: string;
  availableSeats: number;
}): EnrollableBundle {
  const slot: MeetingSlot = {
    slotId: `${params.primaryClassId}-1`,
    classId: params.primaryClassId,
    sectionCode: params.section,
    componentType: params.componentType,
    dayMask: params.dayMask,
    days: [...params.days],
    startMinutes: params.startMinutes,
    endMinutes: params.endMinutes,
    rawStartTime: params.rawStartTime,
    rawEndTime: params.rawEndTime,
    facility: `BLDG ${100 + (params.primaryClassId % 20)}`,
    isTba: false,
    isAcademicLab: params.componentType === 'LAB' && params.isAcademic,
  };

  return {
    bundleId: params.bundleId,
    courseId: params.courseId,
    courseCode: params.courseCode,
    primaryClassId: params.primaryClassId,
    parentClassId: null,
    displaySection: params.section,
    activity: params.activity,
    components: [
      {
        classId: params.primaryClassId,
        parentClassId: null,
        section: params.section,
        componentType: params.componentType,
        facility: slot.facility,
        activity: params.activity,
        maxSeats: 30,
        activeSeats: 30 - params.availableSeats,
        reservedSeats: 0,
        availableSeats: params.availableSeats,
        requiresConsent: false,
        instructors: [],
        slots: [slot],
      },
    ],
    slots: [slot],
    hasTbaSlot: false,
    requiresConsent: false,
    instructors: [],
    availableSeats: params.availableSeats,
    maxSeats: 30,
    isFull: params.availableSeats <= 0,
    timeSignature: computeBundleTimeSignature([slot]),
  };
}

/**
 * Generates a synthetic 40-course catalog (`SUBJ 101`..`SUBJ 139` plus `ACT 101` with 140 sections
 * compressed into 10 distinct time equivalence classes) for equivalence-class & speed benchmarks.
 */
export function buildBenchmarkCatalog(): CourseCatalog {
  const courses: Record<string, Course> = {};

  for (let i = 1; i <= 39; i++) {
    const num = 100 + i;
    const courseCode = `SUBJ ${num}`;
    const courseId = 8000 + i;
    const bundles: EnrollableBundle[] = [];

    for (let s = 0; s < 6; s++) {
      const pattern = DAY_PATTERNS[(i + s) % DAY_PATTERNS.length];
      const time = TIME_SLOTS[(i + s * 2) % TIME_SLOTS.length];
      const classId = courseId * 100 + s + 1;
      bundles.push(
        makeBenchmarkBundle({
          bundleId: String(classId),
          courseId,
          courseCode,
          primaryClassId: classId,
          section: `S${s + 1}`,
          activity: null,
          isAcademic: true,
          componentType: i % 5 === 0 && s % 2 === 1 ? 'LAB' : 'LEC',
          days: pattern.days,
          dayMask: pattern.mask,
          startMinutes: time.start,
          endMinutes: time.end,
          rawStartTime: time.rawStart,
          rawEndTime: time.rawEnd,
          availableSeats: 5 + ((i + s) % 15),
        }),
      );
    }

    courses[courseCode] = {
      courseId,
      courseCode,
      title: `Synthetic Subject ${num}`,
      description: `Benchmark course ${courseCode}.`,
      subject: 'SUBJ',
      courseNumber: String(num),
      units: 3,
      isAcademic: true,
      grading: 'GRD',
      contactHoursRaw: '3 hrs',
      isRepeatable: false,
      isMultipleEnrollment: false,
      acadOrg: 'DSYN',
      acadGroup: 'CAS',
      prerequisites: [],
      bundles,
      activities: [],
    };
  }

  // ACT 101: 140 non-academic activity sections collapsing into 10 distinct time equivalence classes
  const actBundles: EnrollableBundle[] = [];
  for (let k = 0; k < 140; k++) {
    const eqGroup = k % 10;
    const pattern = DAY_PATTERNS[eqGroup % DAY_PATTERNS.length];
    const time = TIME_SLOTS[eqGroup % TIME_SLOTS.length];
    const activity = ACT_ACTIVITIES[k % ACT_ACTIVITIES.length];
    const classId = 990000 + k + 1;
    actBundles.push(
      makeBenchmarkBundle({
        bundleId: String(classId),
        courseId: 9900,
        courseCode: 'ACT 101',
        primaryClassId: classId,
        section: `A${String(k + 1).padStart(3, '0')}`,
        activity,
        isAcademic: false,
        componentType: 'LAB',
        days: pattern.days,
        dayMask: pattern.mask,
        startMinutes: time.start,
        endMinutes: time.end,
        rawStartTime: time.rawStart,
        rawEndTime: time.rawEnd,
        availableSeats: 1 + (k % 20),
      }),
    );
  }

  courses['ACT 101'] = {
    courseId: 9900,
    courseCode: 'ACT 101',
    title: 'Physical Activity Workshop',
    description: 'Synthetic multi-activity benchmark course.',
    subject: 'ACT',
    courseNumber: '101',
    units: 2,
    isAcademic: false,
    grading: 'NCR',
    contactHoursRaw: '2 hrs',
    isRepeatable: true,
    isMultipleEnrollment: true,
    acadOrg: 'DACT',
    acadGroup: 'CAS',
    prerequisites: [],
    bundles: actBundles,
    activities: [...ACT_ACTIVITIES].sort(),
  };

  return {
    schemaVersion: 1,
    termId: 1262,
    updatedAt: '2026-12-23T00:00:00.000Z',
    courses,
    watchlist: [],
  };
}
