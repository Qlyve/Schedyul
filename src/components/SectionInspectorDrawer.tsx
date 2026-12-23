import { useMemo, useState } from 'react';
import {
  Ban,
  BookOpen,
  Check,
  Clock,
  Filter,
  Info,
  ListOrdered,
  Lock,
  MapPin,
  RotateCcw,
  Search,
  ShieldAlert,
  Unlock,
  User,
  Users,
  X,
} from 'lucide-react';
import { DAYS_OF_WEEK } from '../types/index.ts';
import type { Course, DayOfWeek, EnrollableBundle, RuleSet } from '../types/index.ts';
import { DAY_LABELS, formatMinutes12h } from './timeUtils.ts';

export interface SectionInspectorDrawerProps {
  course: Course | null;
  isSelected: boolean;
  rules: RuleSet;
  onClose: () => void;
  onToggleCourse: (courseCode: string) => void;
  onSetAllowedActivities: (courseCode: string, activities: string[]) => void;
  onLockBundle: (courseCode: string, bundleId: string | null) => void;
  onToggleExcludeBundle: (bundleId: string) => void;
  onAddBundlePriority?: (courseCode: string, bundleId: string) => void;
  onHoverBundle?: (bundle: EnrollableBundle | null) => void;
}

interface LectureGroup {
  key: string;
  headerTitle: string;
  headerSchedule: string;
  headerFacility: string;
  headerSeats: string;
  bundles: EnrollableBundle[];
}

function summarizeSlots(bundle: EnrollableBundle): string {
  if (bundle.hasTbaSlot && bundle.slots.every((s) => s.isTba)) return 'TBA';
  return bundle.slots
    .map((s) =>
      s.isTba
        ? `${s.componentType}: TBA`
        : `${s.componentType}: ${s.days.join('/')} ${formatMinutes12h(
            s.startMinutes,
          )}–${formatMinutes12h(s.endMinutes)}`,
    )
    .join(' · ');
}

export function SectionInspectorDrawer({
  course,
  isSelected,
  rules,
  onClose,
  onToggleCourse,
  onSetAllowedActivities,
  onLockBundle,
  onToggleExcludeBundle,
  onAddBundlePriority,
  onHoverBundle,
}: SectionInspectorDrawerProps) {
  const [sectionSearch, setSectionSearch] = useState('');
  const [activitySearch, setActivitySearch] = useState('');
  const [dayFilter, setDayFilter] = useState<DayOfWeek | 'ALL'>('ALL');
  const [hideFull, setHideFull] = useState(false);
  const [hideConsent, setHideConsent] = useState(false);

  const excludedSet = useMemo(
    () => new Set(rules.excludedBundleIds),
    [rules.excludedBundleIds],
  );

  const lockedId = course ? (rules.lockedBundles[course.courseCode] ?? '') : '';
  const allowedActs = course ? (rules.allowedActivities[course.courseCode] ?? []) : [];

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

  const filteredActivities = useMemo(() => {
    if (!course) return [];
    const q = activitySearch.trim().toLowerCase();
    if (!q) return course.activities;
    return course.activities.filter((a) => a.toLowerCase().includes(q));
  }, [course, activitySearch]);

  const activityCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (!course) return counts;
    for (const b of course.bundles) {
      if (b.activity) {
        counts.set(b.activity, (counts.get(b.activity) ?? 0) + 1);
      }
    }
    return counts;
  }, [course]);

  const filteredBundles = useMemo(() => {
    if (!course) return [];
    const q = sectionSearch.trim().toLowerCase();
    const allowedSet = allowedActs.length > 0 ? new Set(allowedActs) : null;

    return course.bundles.filter((b) => {
      if (allowedSet && (!b.activity || !allowedSet.has(b.activity))) {
        return false;
      }
      if (hideFull && b.isFull) return false;
      if (hideConsent && b.requiresConsent) return false;
      if (dayFilter !== 'ALL') {
        const matchesDay = b.slots.some((s) => s.days.includes(dayFilter));
        if (!matchesDay) return false;
      }
      if (q) {
        const haystack = [
          b.displaySection,
          b.activity ?? '',
          b.instructors.join(' '),
          b.components.map((c) => `${c.section} ${c.facility}`).join(' '),
          summarizeSlots(b),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [course, sectionSearch, allowedActs, hideFull, hideConsent, dayFilter]);

  // Group linked LAB bundles under their shared parent Lecture for effortless scanning
  const lectureGroups = useMemo<LectureGroup[]>(() => {
    if (!course) return [];
    const hasLinkedParents = filteredBundles.some(
      (b) => b.parentClassId !== null && b.components.length > 1,
    );
    if (!hasLinkedParents) {
      return [
        {
          key: 'standalone',
          headerTitle: '',
          headerSchedule: '',
          headerFacility: '',
          headerSeats: '',
          bundles: filteredBundles,
        },
      ];
    }

    const byParent = new Map<string, LectureGroup>();
    for (const bundle of filteredBundles) {
      const parentComp = bundle.components.find((c) => c.parentClassId === null);
      const key =
        bundle.parentClassId !== null && parentComp
          ? `parent-${bundle.parentClassId}`
          : 'standalone';

      let group = byParent.get(key);
      if (!group) {
        if (parentComp && bundle.parentClassId !== null) {
          const lecSched =
            parentComp.slots.length === 0 || parentComp.slots.every((s) => s.isTba)
              ? 'TBA'
              : parentComp.slots
                  .map((s) =>
                    s.isTba
                      ? 'TBA'
                      : `${s.days.join('/')} ${formatMinutes12h(
                          s.startMinutes,
                        )}–${formatMinutes12h(s.endMinutes)}`,
                  )
                  .join(', ');
          group = {
            key,
            headerTitle: `Lecture ${parentComp.section}`,
            headerSchedule: lecSched,
            headerFacility: parentComp.facility || 'TBA',
            headerSeats: `${parentComp.availableSeats}/${parentComp.maxSeats} lec seats`,
            bundles: [],
          };
        } else {
          group = {
            key,
            headerTitle: 'Standalone Sections',
            headerSchedule: '',
            headerFacility: '',
            headerSeats: '',
            bundles: [],
          };
        }
        byParent.set(key, group);
      }
      group.bundles.push(bundle);
    }

    return Array.from(byParent.values());
  }, [course, filteredBundles]);

  if (!course) return null;

  const excludedCountForCourse = course.bundles.filter((b) =>
    excludedSet.has(b.bundleId),
  ).length;

  const toggleActivity = (activity: string) => {
    const exists = allowedActs.includes(activity);
    const next = exists
      ? allowedActs.filter((a) => a !== activity)
      : [...allowedActs, activity];
    onSetAllowedActivities(course.courseCode, next);
  };

  const resetCourseOverrides = () => {
    if (lockedId) onLockBundle(course.courseCode, null);
    if (allowedActs.length > 0) onSetAllowedActivities(course.courseCode, []);
    for (const b of course.bundles) {
      if (excludedSet.has(b.bundleId)) {
        onToggleExcludeBundle(b.bundleId);
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/65 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Section Inspector for ${course.courseCode}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onHoverBundle?.(null);
          onClose();
        }
      }}
    >
      <div className="h-full w-full max-w-2xl flex flex-col border-l border-slate-800 bg-slate-900 text-slate-100 shadow-2xl">
        {/* Sticky Drawer Header */}
        <div className="border-b border-slate-800 bg-slate-900/95 px-6 py-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <BookOpen className="h-4 w-4 text-indigo-400 shrink-0" />
                <h2 className="text-lg font-bold tracking-tight text-slate-100">
                  {course.courseCode}
                </h2>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold border ${
                    course.isAcademic
                      ? 'bg-indigo-500/15 border-indigo-500/30 text-indigo-300'
                      : 'bg-teal-500/15 border-teal-500/30 text-teal-300'
                  }`}
                >
                  {course.isAcademic ? 'Academic' : 'Non-Academic'} · {course.units}u
                </span>
                <span className="text-xs text-slate-400">
                  {course.bundles.length} section{course.bundles.length === 1 ? '' : 's'}
                </span>
              </div>
              <p className="text-sm text-slate-300">{course.title || 'Untitled Course'}</p>
              {course.contactHoursRaw && course.contactHoursRaw !== '--' && (
                <p className="text-[11px] text-slate-400">
                  Contact hours: {course.contactHoursRaw} · Org: {course.acadOrg || '—'}
                </p>
              )}
              {course.prerequisites.length > 0 && (
                <div className="pt-1">
                  <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/10 border border-sky-500/30 px-2 py-0.5 text-[11px] text-sky-300">
                    <Info className="h-3 w-3 shrink-0" />
                    Prereq (assumed met): {course.prerequisites.join(', ')}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onToggleCourse(course.courseCode)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  isSelected
                    ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                    : 'bg-indigo-600 text-white hover:bg-indigo-500'
                }`}
              >
                {isSelected ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    In Basket
                  </>
                ) : (
                  '+ Add to Basket'
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  onHoverBundle?.(null);
                  onClose();
                }}
                aria-label="Close section inspector"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Quick Pin Dropdown + Reset Row */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <div className="flex items-center gap-2 flex-1 min-w-[220px]">
              <label
                htmlFor={`lock-bundle-${course.courseCode}`}
                className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 shrink-0"
              >
                Pin Section
              </label>
              <select
                id={`lock-bundle-${course.courseCode}`}
                value={lockedId}
                onChange={(e) =>
                  onLockBundle(course.courseCode, e.target.value ? e.target.value : null)
                }
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              >
                <option value="">Any valid section</option>
                {course.bundles.map((b) => (
                  <option key={b.bundleId} value={b.bundleId}>
                    {b.displaySection}
                    {b.activity ? ` (${b.activity})` : ''} · {b.availableSeats}/{b.maxSeats}{' '}
                    seats
                  </option>
                ))}
              </select>
            </div>

            {(lockedId || allowedActs.length > 0 || excludedCountForCourse > 0) && (
              <button
                type="button"
                onClick={resetCourseOverrides}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100"
              >
                <RotateCcw className="h-3 w-3" />
                Reset Course Filters
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Drawer Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
          {/* Activity Filter Section (for PE / multi-activity courses) */}
          {course.activities.length > 0 && (
            <div className="rounded-xl border border-teal-500/25 bg-teal-950/15 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-teal-300">
                  Filter by Activity ({course.activities.length})
                </span>
                <div className="flex items-center gap-2">
                  {course.activities.length > 6 && (
                    <input
                      type="search"
                      aria-label="Filter activities"
                      value={activitySearch}
                      onChange={(e) => setActivitySearch(e.target.value)}
                      placeholder="Find activity..."
                      className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-teal-400 focus:outline-none"
                    />
                  )}
                  {allowedActs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onSetAllowedActivities(course.courseCode, [])}
                      className="text-xs font-medium text-indigo-300 hover:underline"
                    >
                      Allow all
                    </button>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                {filteredActivities.map((act) => {
                  const checked = allowedActs.includes(act);
                  const count = activityCounts.get(act) ?? 0;
                  return (
                    <label
                      key={act}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-100 font-medium'
                          : 'border-slate-700 bg-slate-950/80 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <input
                        type="checkbox"
                        aria-label={act}
                        checked={checked}
                        onChange={() => toggleActivity(act)}
                        className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-950 text-emerald-500"
                      />
                      <span>{act}</span>
                      <span className="text-[10px] opacity-65">({count})</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Section Search & Quick Filter Bar */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
                <input
                  type="search"
                  aria-label="Search sections"
                  value={sectionSearch}
                  onChange={(e) => setSectionSearch(e.target.value)}
                  placeholder="Filter section code, room, time, or instructor..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hideFull}
                  onChange={(e) => setHideFull(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-indigo-500"
                />
                <span>Open only</span>
              </label>

              <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hideConsent}
                  onChange={(e) => setHideConsent(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-indigo-500"
                />
                <span>No COI</span>
              </label>
            </div>

            {/* Day Filter Chips */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 mr-1">
                <Filter className="h-3 w-3" />
                Day:
              </span>
              <button
                type="button"
                onClick={() => setDayFilter('ALL')}
                className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  dayFilter === 'ALL'
                    ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                    : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                }`}
              >
                All ({course.bundles.length})
              </button>
              {DAYS_OF_WEEK.map((day) => (
                <button
                  key={day}
                  type="button"
                  onClick={() => setDayFilter(dayFilter === day ? 'ALL' : day)}
                  className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    dayFilter === day
                      ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                      : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {DAY_LABELS[day]}
                </button>
              ))}
              <span className="ml-auto text-[11px] text-slate-400">
                Showing {filteredBundles.length} of {course.bundles.length}
              </span>
            </div>
          </div>

          {/* Section Cards (Grouped by Lecture when Coupled) */}
          {filteredBundles.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/50 p-8 text-center text-xs text-slate-400">
              No sections match your current filters. Clear the search or day filter to see all{' '}
              {course.bundles.length} sections.
            </div>
          ) : (
            <div className="space-y-4">
              {lectureGroups.map((group) => (
                <div key={group.key} className="space-y-2">
                  {group.headerTitle && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/90 px-3.5 py-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-indigo-500/20 border border-indigo-400/30 px-1.5 py-0.5 text-[10px] font-bold text-indigo-200">
                          PARENT LEC
                        </span>
                        <span className="font-bold text-slate-100">{group.headerTitle}</span>
                        {group.headerSchedule && (
                          <span className="text-slate-300">{group.headerSchedule}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 text-[11px] text-slate-400">
                        {group.headerFacility && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3 w-3" />
                            {group.headerFacility}
                          </span>
                        )}
                        {group.headerSeats && <span>{group.headerSeats}</span>}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {group.bundles.map((bundle) => {
                      const isPinned = lockedId === bundle.bundleId;
                      const isExcluded = excludedSet.has(bundle.bundleId);
                      const instructorsText =
                        bundle.instructors.length > 0
                          ? bundle.instructors.join(', ')
                          : 'TBA';

                      // When grouped under a parent lecture, emphasize the child lab slots first
                      const primarySlots =
                        group.headerTitle && bundle.parentClassId !== null
                          ? bundle.slots.filter((s) => s.classId === bundle.primaryClassId)
                          : bundle.slots;
                      const displaySlots =
                        primarySlots.length > 0 ? primarySlots : bundle.slots;

                      return (
                        <div
                          key={bundle.bundleId}
                          onMouseEnter={() => onHoverBundle?.(bundle)}
                          onMouseLeave={() => onHoverBundle?.(null)}
                          className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 transition-all ${
                            isPinned
                              ? 'border-amber-400/70 bg-amber-500/10 shadow-sm shadow-amber-500/10'
                              : isExcluded
                                ? 'border-rose-500/40 bg-rose-950/20 opacity-75'
                                : 'border-slate-800 bg-slate-950/70 hover:border-indigo-500/50 hover:bg-slate-950'
                          }`}
                        >
                          <div className="space-y-1.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`text-sm font-bold ${
                                      isExcluded
                                        ? 'line-through text-rose-300'
                                        : 'text-slate-100'
                                    }`}
                                  >
                                    {bundle.displaySection}
                                  </span>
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

                            {/* Meeting Slots */}
                            <div className="space-y-1 text-[11px] text-slate-300">
                              {displaySlots.length === 0 ? (
                                <div className="flex items-center gap-1.5 text-cyan-300">
                                  <Clock className="h-3 w-3 shrink-0" />
                                  <span>TBA Schedule</span>
                                </div>
                              ) : (
                                displaySlots.map((slot) => (
                                  <div
                                    key={slot.slotId}
                                    className="flex flex-wrap items-center gap-1.5"
                                  >
                                    <span className="rounded bg-slate-800 px-1 py-0.5 text-[10px] font-semibold text-slate-300">
                                      {slot.componentType}
                                    </span>
                                    <span className="font-medium text-slate-200">
                                      {slot.isTba
                                        ? 'TBA'
                                        : `${slot.days.join('/')} ${formatMinutes12h(
                                            slot.startMinutes,
                                          )}–${formatMinutes12h(slot.endMinutes)}`}
                                    </span>
                                    <span className="text-slate-400">
                                      · {slot.facility || 'TBA'}
                                    </span>
                                  </div>
                                ))
                              )}
                            </div>

                            <div className="flex items-center gap-1 text-[11px] text-slate-400">
                              <User className="h-3 w-3 shrink-0" />
                              <span className="truncate">{instructorsText}</span>
                            </div>
                          </div>

                          {/* Pin, +Priority & Exclude Controls */}
                          <div className="flex items-center gap-1.5 pt-1.5 border-t border-slate-800/80">
                            {onAddBundlePriority && (() => {
                              const prioRank = priorityRankByBundleId.get(bundle.bundleId);
                              return (
                                <button
                                  type="button"
                                  disabled={prioRank !== undefined}
                                  onClick={() =>
                                    onAddBundlePriority(course.courseCode, bundle.bundleId)
                                  }
                                  className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${
                                    prioRank !== undefined
                                      ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200 cursor-default'
                                      : 'border-indigo-500/40 bg-indigo-600/20 text-indigo-200 hover:bg-indigo-600 hover:text-white'
                                  }`}
                                >
                                  <ListOrdered className="h-3 w-3" />
                                  {prioRank !== undefined ? `#${prioRank}` : '+ Priority'}
                                </button>
                              );
                            })()}
                            <button
                              type="button"
                              onClick={() =>
                                onLockBundle(
                                  course.courseCode,
                                  isPinned ? null : bundle.bundleId,
                                )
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

                            <label
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                                isExcluded
                                  ? 'border-rose-500/60 bg-rose-500/20 text-rose-200'
                                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-rose-500/40'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isExcluded}
                                onChange={() => onToggleExcludeBundle(bundle.bundleId)}
                                aria-label={`Exclude ${course.courseCode} ${bundle.displaySection}`}
                                className="h-3 w-3 rounded border-slate-600 bg-slate-950 text-rose-500"
                              />
                              <Ban className="h-3 w-3" />
                              <span>{isExcluded ? 'Excluded' : 'Exclude'}</span>
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
