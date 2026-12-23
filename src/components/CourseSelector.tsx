import { useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Info,
  Lock,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import type { Course, RuleSet } from '../types/index.ts';
import { formatMinutes12h } from './timeUtils.ts';

export interface CourseSelectorProps {
  courses: Course[];
  selectedCourseCodes: string[];
  rules: RuleSet;
  onToggleCourse: (courseCode: string) => void;
  onSetAllowedActivities: (courseCode: string, activities: string[]) => void;
  onLockBundle: (courseCode: string, bundleId: string | null) => void;
  onToggleExcludeBundle: (bundleId: string) => void;
}

export function CourseSelector({
  courses,
  selectedCourseCodes,
  rules,
  onToggleCourse,
  onSetAllowedActivities,
  onLockBundle,
  onToggleExcludeBundle,
}: CourseSelectorProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedCourseCode, setExpandedCourseCode] = useState<string | null>(null);

  const selectedSet = useMemo(
    () => new Set(selectedCourseCodes),
    [selectedCourseCodes],
  );

  const { academicUnits, nonAcademicUnits } = useMemo(() => {
    let acad = 0;
    let nonAcad = 0;
    for (const c of courses) {
      if (!selectedSet.has(c.courseCode)) continue;
      if (c.isAcademic) {
        acad += c.units;
      } else {
        nonAcad += c.units;
      }
    }
    return { academicUnits: acad, nonAcademicUnits: nonAcad };
  }, [courses, selectedSet]);

  const filteredCourses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return courses;
    return courses.filter(
      (c) =>
        c.courseCode.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.activities.some((a) => a.toLowerCase().includes(q)),
    );
  }, [courses, searchQuery]);

  const excludedSet = useMemo(
    () => new Set(rules.excludedBundleIds),
    [rules.excludedBundleIds],
  );

  const toggleActivity = (course: Course, activity: string) => {
    const current = rules.allowedActivities[course.courseCode] ?? [];
    const exists = current.includes(activity);
    const next = exists
      ? current.filter((a) => a !== activity)
      : [...current, activity];
    onSetAllowedActivities(course.courseCode, next);
  };

  return (
    <section
      aria-label="Course Selector"
      className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-indigo-400" />
          <h2 className="text-sm font-semibold text-slate-100">
            Courses ({selectedCourseCodes.length}/{courses.length})
          </h2>
        </div>

        {/* Separate Academic & Non-Academic Unit Totals */}
        <div className="flex items-center gap-1.5 text-[11px] font-medium">
          <span
            aria-label="Academic units total"
            className="rounded-full bg-indigo-500/15 border border-indigo-500/30 px-2 py-0.5 text-indigo-200"
          >
            Acad: {academicUnits}u
          </span>
          <span
            aria-label="Non-academic units total"
            className="rounded-full bg-teal-500/15 border border-teal-500/30 px-2 py-0.5 text-teal-200"
          >
            Non-Acad: {nonAcademicUnits}u
          </span>
        </div>
      </div>

      {/* Search Box */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
        <input
          type="search"
          aria-label="Search courses"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search code, title, or activity..."
          className="w-full rounded-xl border border-slate-700/80 bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
        />
      </div>

      {/* Catalog List */}
      {courses.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 p-4 text-center text-xs text-slate-400">
          No courses imported yet. Import JSON or load the synthetic sample catalog to begin.
        </p>
      ) : (
        <div className="max-h-80 overflow-y-auto pr-1 space-y-2">
          {filteredCourses.length === 0 && (
            <p className="py-4 text-center text-xs text-slate-500">
              No courses match &ldquo;{searchQuery}&rdquo;.
            </p>
          )}
          {filteredCourses.map((course) => {
            const isSelected = selectedSet.has(course.courseCode);
            const isExpanded = expandedCourseCode === course.courseCode;
            const lockedId = rules.lockedBundles[course.courseCode] ?? '';
            const allowedActs = rules.allowedActivities[course.courseCode] ?? [];
            const excludedCountForCourse = course.bundles.filter((b) =>
              excludedSet.has(b.bundleId),
            ).length;

            return (
              <div
                key={course.courseCode}
                className={`rounded-xl border transition-colors ${
                  isSelected
                    ? 'border-indigo-500/50 bg-indigo-950/20'
                    : 'border-slate-800 bg-slate-950/50 hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2 p-2.5">
                  <button
                    type="button"
                    onClick={() => onToggleCourse(course.courseCode)}
                    aria-pressed={isSelected}
                    aria-label={`Select ${course.courseCode}`}
                    className="flex flex-1 items-start gap-2.5 text-left"
                  >
                    <span
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        isSelected
                          ? 'border-indigo-400 bg-indigo-500 text-white'
                          : 'border-slate-600 bg-slate-900'
                      }`}
                    >
                      {isSelected && <Check className="h-3 w-3" />}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-100">
                          {course.courseCode}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            course.isAcademic
                              ? 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                              : 'bg-teal-500/15 text-teal-300 border border-teal-500/30'
                          }`}
                        >
                          {course.isAcademic ? 'Academic' : 'Non-Acad'}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {course.units}u · {course.bundles.length} sec
                        </span>
                      </div>
                      <p className="truncate text-[11px] text-slate-300">
                        {course.title || 'Untitled Course'}
                      </p>

                      {/* Non-blocking Prerequisite Reminder Chips */}
                      {course.prerequisites.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 pt-0.5">
                          <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/10 border border-sky-500/30 px-1.5 py-0.5 text-[10px] text-sky-300">
                            <Info className="h-2.5 w-2.5" />
                            Prereq: {course.prerequisites.join(', ')}
                          </span>
                        </div>
                      )}

                      {/* Active Pin / Activity Badges */}
                      {isSelected &&
                        (lockedId ||
                          allowedActs.length > 0 ||
                          excludedCountForCourse > 0) && (
                          <div className="flex flex-wrap gap-1 pt-0.5 text-[10px]">
                            {lockedId && (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 text-amber-200">
                                <Lock className="h-2.5 w-2.5" />
                                Pinned
                              </span>
                            )}
                            {allowedActs.length > 0 && (
                              <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 text-emerald-200">
                                Activities: {allowedActs.length}
                              </span>
                            )}
                            {excludedCountForCourse > 0 && (
                              <span className="rounded bg-rose-500/15 border border-rose-500/30 px-1.5 py-0.5 text-rose-200">
                                Excluded: {excludedCountForCourse}
                              </span>
                            )}
                          </div>
                        )}
                    </div>
                  </button>

                  {isSelected && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCourseCode(isExpanded ? null : course.courseCode)
                      }
                      aria-expanded={isExpanded}
                      aria-label={`Configure ${course.courseCode} sections and activities`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                    >
                      <SlidersHorizontal className="h-3 w-3" />
                      {isExpanded ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )}
                    </button>
                  )}
                </div>

                {/* Per-Course Options Drawer */}
                {isSelected && isExpanded && (
                  <div className="border-t border-slate-800/80 bg-slate-950/70 px-3 py-2.5 space-y-3 text-xs">
                    {/* Activity Multi-Select Filter */}
                    {course.activities.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                            Allowed Activities
                          </span>
                          {allowedActs.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                onSetAllowedActivities(course.courseCode, [])
                              }
                              className="text-[11px] text-indigo-400 hover:underline"
                            >
                              Allow all
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {course.activities.map((act) => {
                            const checked = allowedActs.includes(act);
                            return (
                              <label
                                key={act}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] cursor-pointer ${
                                  checked
                                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                                    : 'border-slate-700 bg-slate-900 text-slate-300'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleActivity(course, act)}
                                  className="h-3 w-3 rounded border-slate-600 bg-slate-950 text-emerald-500"
                                />
                                <span>{act}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Pin / Lock Section */}
                    <div className="space-y-1">
                      <label
                        htmlFor={`lock-bundle-${course.courseCode}`}
                        className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
                      >
                        Pin Specific Section
                      </label>
                      <select
                        id={`lock-bundle-${course.courseCode}`}
                        value={lockedId}
                        onChange={(e) =>
                          onLockBundle(
                            course.courseCode,
                            e.target.value ? e.target.value : null,
                          )
                        }
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="">Any valid section</option>
                        {course.bundles.map((b) => (
                          <option key={b.bundleId} value={b.bundleId}>
                            {b.displaySection}
                            {b.activity ? ` (${b.activity})` : ''} · {b.availableSeats}/
                            {b.maxSeats} seats
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Exclude Individual Sections */}
                    <div className="space-y-1.5">
                      <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Sections (Toggle to Exclude)
                      </span>
                      <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                        {course.bundles.map((bundle) => {
                          const isExcluded = excludedSet.has(bundle.bundleId);
                          const timeSummary = bundle.hasTbaSlot
                            ? 'TBA'
                            : bundle.slots
                                .filter((s) => !s.isTba)
                                .map(
                                  (s) =>
                                    `${s.days.join('/')} ${formatMinutes12h(s.startMinutes)}-${formatMinutes12h(s.endMinutes)}`,
                                )
                                .join(', ');

                          return (
                            <label
                              key={bundle.bundleId}
                              className={`flex items-center justify-between gap-2 rounded-lg border px-2 py-1 text-[11px] cursor-pointer ${
                                isExcluded
                                  ? 'border-rose-500/40 bg-rose-950/20 text-rose-300 line-through'
                                  : 'border-slate-800 bg-slate-900/70 text-slate-200'
                              }`}
                            >
                              <span className="flex items-center gap-1.5 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={isExcluded}
                                  onChange={() => onToggleExcludeBundle(bundle.bundleId)}
                                  aria-label={`Exclude ${course.courseCode} ${bundle.displaySection}`}
                                  className="h-3 w-3 rounded border-slate-600 bg-slate-950 text-rose-500"
                                />
                                <span className="font-semibold shrink-0">
                                  {bundle.displaySection}
                                </span>
                                {bundle.activity && (
                                  <span className="truncate text-teal-300">
                                    {bundle.activity}
                                  </span>
                                )}
                                <span className="truncate text-slate-400">
                                  {timeSummary}
                                </span>
                              </span>
                              <span className="shrink-0 text-[10px] text-slate-400">
                                {bundle.availableSeats} left
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
