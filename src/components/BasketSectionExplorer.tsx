import { useMemo, useState } from 'react';
import {
  Ban,
  Clock,
  Filter,
  ListOrdered,
  Lock,
  MapPin,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Unlock,
  User,
  Users,
} from 'lucide-react';
import { DAYS_OF_WEEK } from '../types/index.ts';
import type {
  Course,
  DayOfWeek,
  EnrollableBundle,
  MeetingSlot,
  RuleSet,
} from '../types/index.ts';
import { DAY_LABELS, formatMinutes12h } from './timeUtils.ts';

export interface BasketSectionExplorerProps {
  selectedCourses: Course[];
  rules: RuleSet;
  onLockBundle: (courseCode: string, bundleId: string | null) => void;
  onToggleExcludeBundle: (bundleId: string) => void;
  onAddBundlePriority: (courseCode: string, bundleId: string) => void;
  onInspectCourse: (courseCode: string) => void;
}

type ComponentFilter = 'ALL' | 'LAB' | 'LEC';
type TimeMatchMode = 'INSIDE' | 'OVERLAPS';

const TIME_OPTIONS: number[] = [];
for (let m = 420; m <= 1260; m += 30) {
  TIME_OPTIONS.push(m);
}

const DAY_ORDER_INDEX: Readonly<Record<DayOfWeek, number>> = {
  MON: 0,
  TUE: 1,
  WED: 2,
  THU: 3,
  FRI: 4,
  SAT: 5,
};

interface MatchedBundleEntry {
  course: Course;
  bundle: EnrollableBundle;
  matchedSlots: MeetingSlot[];
  sortDayIndex: number;
  sortStartMinutes: number;
}

function getCourseSubject(course: Course): string {
  return (course.subject || course.courseCode.split(' ')[0] || 'OTHER').toUpperCase();
}

export function BasketSectionExplorer({
  selectedCourses,
  rules,
  onLockBundle,
  onToggleExcludeBundle,
  onAddBundlePriority,
  onInspectCourse,
}: BasketSectionExplorerProps) {
  const [checkedSubjects, setCheckedSubjects] = useState<string[]>([]);
  const [checkedCourseCodes, setCheckedCourseCodes] = useState<string[]>([]);
  const [componentFilter, setComponentFilter] = useState<ComponentFilter>('ALL');
  const [checkedDays, setCheckedDays] = useState<DayOfWeek[]>([]);
  const [startMinutes, setStartMinutes] = useState<number | ''>('');
  const [endMinutes, setEndMinutes] = useState<number | ''>('');
  const [timeMatchMode, setTimeMatchMode] = useState<TimeMatchMode>('INSIDE');
  const [academicLabsOnly, setAcademicLabsOnly] = useState(false);
  const [openOnly, setOpenOnly] = useState(false);
  const [noConsentOnly, setNoConsentOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [groupByCourse, setGroupByCourse] = useState(true);

  const excludedSet = useMemo(
    () => new Set(rules.excludedBundleIds),
    [rules.excludedBundleIds],
  );

  const priorityRankByBundleId = useMemo(() => {
    const map = new Map<string, number>();
    const enabled = (rules.priorityRules ?? []).filter((r) => r.enabled);
    enabled.forEach((rule, idx) => {
      if (rule.mode === 'BUNDLE' && rule.preferredBundleId && !map.has(rule.preferredBundleId)) {
        map.set(rule.preferredBundleId, idx + 1);
      }
    });
    return map;
  }, [rules.priorityRules]);

  // Dynamically extract ONLY the subjects present in the user's current Basket (e.g., CMSC, HK, MATH)
  const basketSubjects = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of selectedCourses) {
      const subj = getCourseSubject(c);
      counts.set(subj, (counts.get(subj) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [selectedCourses]);

  // Keep subject & course checkbox filters sanitized against current basket
  const activeSubjects = useMemo(() => {
    const valid = new Set(basketSubjects.map(([s]) => s));
    return checkedSubjects.filter((s) => valid.has(s));
  }, [basketSubjects, checkedSubjects]);

  const activeCourseCodes = useMemo(() => {
    const valid = new Set(selectedCourses.map((c) => c.courseCode));
    return checkedCourseCodes.filter((c) => valid.has(c));
  }, [selectedCourses, checkedCourseCodes]);

  const toggleSubject = (subj: string) => {
    setCheckedSubjects((prev) =>
      prev.includes(subj) ? prev.filter((s) => s !== subj) : [...prev, subj],
    );
  };

  const toggleCourseFilter = (code: string) => {
    setCheckedCourseCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code],
    );
  };

  const toggleDay = (day: DayOfWeek) => {
    setCheckedDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day],
    );
  };

  const clearAllFilters = () => {
    setCheckedSubjects([]);
    setCheckedCourseCodes([]);
    setComponentFilter('ALL');
    setCheckedDays([]);
    setStartMinutes('');
    setEndMinutes('');
    setAcademicLabsOnly(false);
    setOpenOnly(false);
    setNoConsentOnly(false);
    setSearchQuery('');
  };

  const hasActiveFilters =
    activeSubjects.length > 0 ||
    activeCourseCodes.length > 0 ||
    componentFilter !== 'ALL' ||
    checkedDays.length > 0 ||
    startMinutes !== '' ||
    endMinutes !== '' ||
    academicLabsOnly ||
    openOnly ||
    noConsentOnly ||
    searchQuery.trim() !== '';

  const totalBasketSections = useMemo(
    () => selectedCourses.reduce((sum, c) => sum + c.bundles.length, 0),
    [selectedCourses],
  );

  // Filter every section across all basket courses by subject, component (LAB/LEC), days, time window, and flags
  const matchedEntries = useMemo<MatchedBundleEntry[]>(() => {
    const subjSet = activeSubjects.length > 0 ? new Set(activeSubjects) : null;
    const courseSet = activeCourseCodes.length > 0 ? new Set(activeCourseCodes) : null;
    const daySet = checkedDays.length > 0 ? new Set(checkedDays) : null;
    const hasTimeFilter = startMinutes !== '' || endMinutes !== '';
    const minStart = startMinutes === '' ? null : startMinutes;
    const maxEnd = endMinutes === '' ? null : endMinutes;
    const q = searchQuery.trim().toLowerCase();

    const results: MatchedBundleEntry[] = [];

    for (const course of selectedCourses) {
      if (subjSet && !subjSet.has(getCourseSubject(course))) continue;
      if (courseSet && !courseSet.has(course.courseCode)) continue;

      for (const bundle of course.bundles) {
        if (openOnly && bundle.isFull) continue;
        if (noConsentOnly && bundle.requiresConsent) continue;

        if (q) {
          const hay = [
            course.courseCode,
            course.title,
            bundle.displaySection,
            bundle.activity ?? '',
            bundle.instructors.join(' '),
            bundle.components.map((c) => c.facility).join(' '),
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) continue;
        }

        // Determine candidate slots matching component filter
        const componentSlots = bundle.slots.filter((slot) => {
          if (componentFilter === 'LAB') {
            if (slot.componentType.toUpperCase() !== 'LAB') return false;
            if (academicLabsOnly && !slot.isAcademicLab) return false;
            return true;
          }
          if (componentFilter === 'LEC') {
            return slot.componentType.toUpperCase() === 'LEC';
          }
          if (academicLabsOnly && slot.componentType.toUpperCase() === 'LAB') {
            return slot.isAcademicLab;
          }
          return true;
        });

        // If user filtered specifically for LAB or LEC (or academic labs), bundle must have such a slot
        if (
          (componentFilter !== 'ALL' || academicLabsOnly) &&
          componentSlots.length === 0
        ) {
          continue;
        }

        // Check day & time window constraints against the targeted component slots
        let matchingSlots: MeetingSlot[];
        if (daySet || hasTimeFilter) {
          matchingSlots = componentSlots.filter((slot) => {
            if (slot.isTba || slot.startMinutes === null || slot.endMinutes === null) {
              return false;
            }
            if (daySet && !slot.days.some((d) => daySet.has(d))) {
              return false;
            }
            if (hasTimeFilter) {
              if (timeMatchMode === 'INSIDE') {
                if (minStart !== null && slot.startMinutes < minStart) return false;
                if (maxEnd !== null && slot.endMinutes > maxEnd) return false;
              } else {
                // OVERLAPS mode
                const winStart = minStart ?? 0;
                const winEnd = maxEnd ?? 1440;
                if (slot.startMinutes >= winEnd || slot.endMinutes <= winStart) {
                  return false;
                }
              }
            }
            return true;
          });

          if (matchingSlots.length === 0) continue;
        } else {
          matchingSlots = componentSlots.length > 0 ? componentSlots : bundle.slots;
        }

        // Compute sort key from earliest matching timed slot
        let sortDayIndex = 99;
        let sortStartMinutes = 9999;
        for (const s of matchingSlots) {
          if (!s.isTba && s.startMinutes !== null) {
            for (const d of s.days) {
              const di = DAY_ORDER_INDEX[d];
              if (
                di < sortDayIndex ||
                (di === sortDayIndex && s.startMinutes < sortStartMinutes)
              ) {
                sortDayIndex = di;
                sortStartMinutes = s.startMinutes;
              }
            }
          }
        }

        results.push({
          course,
          bundle,
          matchedSlots: matchingSlots,
          sortDayIndex,
          sortStartMinutes,
        });
      }
    }

    results.sort((a, b) => {
      if (!groupByCourse) {
        if (a.sortDayIndex !== b.sortDayIndex) return a.sortDayIndex - b.sortDayIndex;
        if (a.sortStartMinutes !== b.sortStartMinutes) {
          return a.sortStartMinutes - b.sortStartMinutes;
        }
      }
      const codeCmp = a.course.courseCode.localeCompare(b.course.courseCode);
      if (codeCmp !== 0) return codeCmp;
      return a.bundle.displaySection.localeCompare(b.bundle.displaySection);
    });

    return results;
  }, [
    selectedCourses,
    activeSubjects,
    activeCourseCodes,
    checkedDays,
    componentFilter,
    startMinutes,
    endMinutes,
    timeMatchMode,
    academicLabsOnly,
    openOnly,
    noConsentOnly,
    searchQuery,
    groupByCourse,
  ]);

  const groupedByCourse = useMemo(() => {
    const map = new Map<string, { course: Course; entries: MatchedBundleEntry[] }>();
    for (const entry of matchedEntries) {
      let bucket = map.get(entry.course.courseCode);
      if (!bucket) {
        bucket = { course: entry.course, entries: [] };
        map.set(entry.course.courseCode, bucket);
      }
      bucket.entries.push(entry);
    }
    return Array.from(map.values());
  }, [matchedEntries]);

  if (selectedCourses.length === 0) {
    return (
      <section
        aria-label="Basket Section Explorer"
        className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-10 text-center space-y-2"
      >
        <Filter className="mx-auto h-8 w-8 text-slate-600" />
        <h3 className="text-sm font-semibold text-slate-200">
          Add Courses to Your Basket First
        </h3>
        <p className="text-xs text-slate-400 max-w-md mx-auto">
          Click <strong>+</strong> on courses in the left panel to add them to your basket,
          then browse all their lectures and labs here by subject, day, and time window.
        </p>
      </section>
    );
  }

  const renderSectionCard = (entry: MatchedBundleEntry) => {
    const { course, bundle, matchedSlots } = entry;
    const isPinned = rules.lockedBundles[course.courseCode] === bundle.bundleId;
    const isExcluded = excludedSet.has(bundle.bundleId);
    const prioRank = priorityRankByBundleId.get(bundle.bundleId);
    const matchedSlotIds = new Set(matchedSlots.map((s) => s.slotId));
    const instructorsText =
      bundle.instructors.length > 0 ? bundle.instructors.join(', ') : 'TBA';

    return (
      <div
        key={bundle.bundleId}
        className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 transition-all ${
          isPinned
            ? 'border-amber-400/70 bg-amber-500/10'
            : isExcluded
              ? 'border-rose-500/40 bg-rose-950/20 opacity-75'
              : 'border-slate-800 bg-slate-950/75 hover:border-indigo-500/50'
        }`}
      >
        <div className="space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`text-xs font-bold ${
                    isExcluded ? 'line-through text-rose-300' : 'text-slate-100'
                  }`}
                >
                  {course.courseCode} {bundle.displaySection}
                </span>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                  {getCourseSubject(course)}
                </span>
                {prioRank !== undefined && (
                  <span className="rounded bg-indigo-500/25 border border-indigo-400/40 px-1.5 py-0.5 text-[10px] font-bold text-indigo-200">
                    Priority #{prioRank}
                  </span>
                )}
                {bundle.requiresConsent && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 border border-amber-400/40 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                    <ShieldAlert className="h-2.5 w-2.5" />
                    COI
                  </span>
                )}
                {bundle.isFull && (
                  <span className="rounded bg-rose-500/20 border border-rose-400/40 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200">
                    FULL
                  </span>
                )}
              </div>
              {bundle.activity && (
                <div className="mt-0.5 text-xs font-semibold text-teal-300">
                  {bundle.activity}
                </div>
              )}
            </div>

            <span
              className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium shrink-0 ${
                bundle.isFull
                  ? 'bg-rose-500/15 text-rose-300'
                  : bundle.availableSeats <= 3
                    ? 'bg-amber-500/15 text-amber-300'
                    : 'bg-emerald-500/15 text-emerald-300'
              }`}
            >
              <Users className="h-3 w-3" />
              {bundle.availableSeats}/{bundle.maxSeats}
            </span>
          </div>

          {/* All Meeting Slots of this bundle, highlighting the ones matching active Day/Time/LAB filter */}
          <div className="space-y-1 text-[11px]">
            {bundle.slots.length === 0 ? (
              <div className="flex items-center gap-1.5 text-cyan-300">
                <Clock className="h-3 w-3 shrink-0" />
                <span>TBA Schedule</span>
              </div>
            ) : (
              bundle.slots.map((slot) => {
                const highlighted =
                  hasActiveFilters && matchedSlotIds.has(slot.slotId);
                return (
                  <div
                    key={slot.slotId}
                    className={`flex flex-wrap items-center gap-1.5 rounded-md px-1.5 py-0.5 ${
                      highlighted
                        ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-100'
                        : 'text-slate-300'
                    }`}
                  >
                    <span
                      className={`rounded px-1 py-0.2 text-[10px] font-bold ${
                        slot.componentType === 'LAB'
                          ? 'bg-indigo-500/25 text-indigo-200'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {slot.componentType}
                    </span>
                    <span className="font-medium">
                      {slot.isTba
                        ? 'TBA'
                        : `${slot.days.join('/')} ${formatMinutes12h(
                            slot.startMinutes,
                          )}–${formatMinutes12h(slot.endMinutes)}`}
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-slate-400">
                      <MapPin className="h-2.5 w-2.5" />
                      {slot.facility || 'TBA'}
                    </span>
                  </div>
                );
              })
            )}
          </div>

          <div className="flex items-center gap-1 text-[10px] text-slate-400">
            <User className="h-3 w-3 shrink-0" />
            <span className="truncate">{instructorsText}</span>
          </div>
        </div>

        {/* Actions: + Priority | Pin | Exclude */}
        <div className="flex items-center gap-1.5 pt-2 border-t border-slate-800/80">
          <button
            type="button"
            disabled={prioRank !== undefined}
            onClick={() => onAddBundlePriority(course.courseCode, bundle.bundleId)}
            className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${
              prioRank !== undefined
                ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200 cursor-default'
                : 'border-indigo-500/40 bg-indigo-600/20 text-indigo-200 hover:bg-indigo-600 hover:text-white'
            }`}
          >
            <ListOrdered className="h-3 w-3" />
            {prioRank !== undefined ? `#${prioRank}` : '+ Priority'}
          </button>

          <button
            type="button"
            onClick={() =>
              onLockBundle(course.courseCode, isPinned ? null : bundle.bundleId)
            }
            className={`flex-1 inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${
              isPinned
                ? 'border-amber-400 bg-amber-500 text-slate-950'
                : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-amber-400/60 hover:text-amber-200'
            }`}
          >
            {isPinned ? (
              <>
                <Unlock className="h-3 w-3" />
                Pinned
              </>
            ) : (
              <>
                <Lock className="h-3 w-3" />
                Pin
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onToggleExcludeBundle(bundle.bundleId)}
            aria-pressed={isExcluded}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
              isExcluded
                ? 'border-rose-500/60 bg-rose-500/20 text-rose-200'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-rose-500/40 hover:text-rose-200'
            }`}
          >
            <Ban className="h-3 w-3" />
            {isExcluded ? 'Excluded' : 'Exclude'}
          </button>
        </div>
      </div>
    );
  };

  return (
    <section
      aria-label="Basket Section Explorer"
      className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-indigo-400" />
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Browse Basket Sections &amp; Labs by Schedule
            </h2>
            <p className="text-[11px] text-slate-400">
              Filter across all {selectedCourses.length} course(s) in your basket by
              subject, LAB/LEC, day, and time window.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1 text-xs text-slate-300">
            Showing <strong className="text-emerald-300">{matchedEntries.length}</strong> of{' '}
            {totalBasketSections} sections
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100"
            >
              <RotateCcw className="h-3 w-3" />
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Multi-Checkbox Filter Panel */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 space-y-3.5 text-xs">
        {/* Row 1: Basket Subjects Checkboxes (Only subjects inside your basket!) */}
        <div className="space-y-1.5">
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            1. Basket Subjects (Check to Filter)
          </span>
          <div className="flex flex-wrap gap-1.5">
            {basketSubjects.map(([subj, count]) => {
              const checked = activeSubjects.includes(subj);
              return (
                <label
                  key={subj}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs cursor-pointer transition-colors ${
                    checked
                      ? 'border-indigo-400 bg-indigo-500/20 text-indigo-100 font-semibold'
                      : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <input
                    type="checkbox"
                    aria-label={`Filter subject ${subj}`}
                    checked={checked}
                    onChange={() => toggleSubject(subj)}
                    className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-950 text-indigo-500"
                  />
                  <span>{subj}</span>
                  <span className="text-[10px] opacity-70">({count})</span>
                </label>
              );
            })}
          </div>

          {/* Individual Course Pills within Selected Subjects */}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {selectedCourses
              .filter(
                (c) =>
                  activeSubjects.length === 0 ||
                  activeSubjects.includes(getCourseSubject(c)),
              )
              .map((course) => {
                const checked = activeCourseCodes.includes(course.courseCode);
                return (
                  <label
                    key={course.courseCode}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] cursor-pointer transition-colors ${
                      checked
                        ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-100 font-semibold'
                        : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <input
                      type="checkbox"
                      aria-label={`Filter course ${course.courseCode}`}
                      checked={checked}
                      onChange={() => toggleCourseFilter(course.courseCode)}
                      className="h-3 w-3 rounded border-slate-600 bg-slate-950 text-emerald-500"
                    />
                    <span>{course.courseCode}</span>
                  </label>
                );
              })}
          </div>
        </div>

        {/* Row 2: Component (All / LAB / LEC) + Day Checkboxes (Mon-Sat) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 border-t border-slate-800/80 pt-3">
          <div className="space-y-1.5">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              2. Class Type
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['ALL', 'All Slots'],
                  ['LAB', 'LAB Only'],
                  ['LEC', 'LEC Only'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={componentFilter === mode}
                  onClick={() => setComponentFilter(mode)}
                  className={`rounded-lg border py-1.5 text-xs font-semibold transition-colors ${
                    componentFilter === mode
                      ? 'border-indigo-400 bg-indigo-600 text-white'
                      : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              3. Meeting Day(s)
            </span>
            <div className="grid grid-cols-6 gap-1">
              {DAYS_OF_WEEK.map((day) => {
                const checked = checkedDays.includes(day);
                return (
                  <label
                    key={day}
                    className={`flex items-center justify-center gap-1 rounded-lg border py-1.5 text-[11px] font-semibold cursor-pointer transition-colors ${
                      checked
                        ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-100'
                        : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <input
                      type="checkbox"
                      aria-label={`Explorer day ${day}`}
                      checked={checked}
                      onChange={() => toggleDay(day)}
                      className="sr-only"
                    />
                    <span>{DAY_LABELS[day]}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        {/* Row 3: Time Window (e.g. 1:00 PM - 4:00 PM) + Quick Presets + Search */}
        <div className="space-y-2.5 border-t border-slate-800/80 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              4. Time Window
            </span>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setStartMinutes(420);
                  setEndMinutes(720);
                }}
                className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300 hover:border-indigo-400 hover:text-indigo-200"
              >
                Morning (7–12)
              </button>
              <button
                type="button"
                onClick={() => {
                  setStartMinutes(780);
                  setEndMinutes(960);
                }}
                className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300 hover:border-indigo-400 hover:text-indigo-200"
              >
                1:00–4:00 PM
              </button>
              <button
                type="button"
                onClick={() => {
                  setStartMinutes(960);
                  setEndMinutes(1140);
                }}
                className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300 hover:border-indigo-400 hover:text-indigo-200"
              >
                4:00–7:00 PM
              </button>
              {(startMinutes !== '' || endMinutes !== '') && (
                <button
                  type="button"
                  onClick={() => {
                    setStartMinutes('');
                    setEndMinutes('');
                  }}
                  className="text-indigo-300 hover:underline"
                >
                  Any time
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Explorer start time"
              value={startMinutes}
              onChange={(e) =>
                setStartMinutes(e.target.value === '' ? '' : Number(e.target.value))
              }
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option value="">From: Any</option>
              {TIME_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  From: {formatMinutes12h(m)}
                </option>
              ))}
            </select>

            <select
              aria-label="Explorer end time"
              value={endMinutes}
              onChange={(e) =>
                setEndMinutes(e.target.value === '' ? '' : Number(e.target.value))
              }
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option value="">To: Any</option>
              {TIME_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  To: {formatMinutes12h(m)}
                </option>
              ))}
            </select>

            <select
              aria-label="Time window match mode"
              value={timeMatchMode}
              onChange={(e) => setTimeMatchMode(e.target.value as TimeMatchMode)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="INSIDE">Fits inside window</option>
              <option value="OVERLAPS">Overlaps window</option>
            </select>

            <div className="relative flex-1 min-w-[180px]">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
              <input
                type="search"
                aria-label="Search basket sections"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search section, activity, room..."
                className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-8 pr-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Extra quick checkboxes & Grouping toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={academicLabsOnly}
                  onChange={(e) => setAcademicLabsOnly(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-950 text-indigo-500"
                />
                <span>Academic labs only</span>
              </label>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={openOnly}
                  onChange={(e) => setOpenOnly(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-950 text-indigo-500"
                />
                <span>Open seats only</span>
              </label>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={noConsentOnly}
                  onChange={(e) => setNoConsentOnly(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-950 text-indigo-500"
                />
                <span>No Consent (COI)</span>
              </label>
            </div>

            <div className="inline-flex items-center rounded-lg border border-slate-800 bg-slate-900 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setGroupByCourse(true)}
                className={`rounded-md px-2 py-0.5 font-medium ${
                  groupByCourse ? 'bg-slate-800 text-indigo-200' : 'text-slate-400'
                }`}
              >
                Group by Course
              </button>
              <button
                type="button"
                onClick={() => setGroupByCourse(false)}
                className={`rounded-md px-2 py-0.5 font-medium ${
                  !groupByCourse ? 'bg-slate-800 text-indigo-200' : 'text-slate-400'
                }`}
              >
                Sort by Day &amp; Time
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Matching Results */}
      {matchedEntries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 p-8 text-center text-xs text-slate-400">
          No sections in your basket match the selected subject, class type, day, and time
          filters.
        </div>
      ) : groupByCourse ? (
        <div className="space-y-4">
          {groupedByCourse.map(({ course, entries }) => (
            <div key={course.courseCode} className="space-y-2">
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-bold text-slate-100">
                    {course.courseCode} — {course.title}
                  </h3>
                  <span className="rounded-full bg-indigo-500/15 border border-indigo-500/30 px-2 py-0.5 text-[10px] font-semibold text-indigo-200">
                    {entries.length} match{entries.length === 1 ? '' : 'es'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onInspectCourse(course.courseCode)}
                  className="text-[11px] font-medium text-indigo-300 hover:underline"
                >
                  Open full drawer
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                {entries.map(renderSectionCard)}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {matchedEntries.map(renderSectionCard)}
        </div>
      )}
    </section>
  );
}
