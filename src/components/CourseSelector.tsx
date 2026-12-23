import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronRight,
  Info,
  Lock,
  PanelLeftClose,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { Course, RuleSet } from '../types/index.ts';

export interface CourseSelectorProps {
  courses: Course[];
  selectedCourseCodes: string[];
  rules: RuleSet;
  inspectingCourseCode?: string | null;
  onToggleCourse: (courseCode: string) => void;
  onInspectCourse: (courseCode: string) => void;
  onCollapseSidebar?: () => void;
}

export function CourseSelector({
  courses,
  selectedCourseCodes,
  rules,
  inspectingCourseCode = null,
  onToggleCourse,
  onInspectCourse,
  onCollapseSidebar,
}: CourseSelectorProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [viewFilter, setViewFilter] = useState<'ALL' | 'SELECTED'>('ALL');
  const [subjectFilter, setSubjectFilter] = useState<string>('ALL');

  const selectedSet = useMemo(
    () => new Set(selectedCourseCodes),
    [selectedCourseCodes],
  );

  const excludedSet = useMemo(
    () => new Set(rules.excludedBundleIds),
    [rules.excludedBundleIds],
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

  // Scope courses to the active tab first so department chips reflect ONLY basket subjects when in "My Basket"
  const tabScopedCourses = useMemo(() => {
    if (viewFilter === 'SELECTED') {
      return courses.filter((c) => selectedSet.has(c.courseCode));
    }
    return courses;
  }, [courses, viewFilter, selectedSet]);

  const subjectCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of tabScopedCourses) {
      const subj = (c.subject || c.courseCode.split(' ')[0] || '').toUpperCase();
      if (subj) {
        counts.set(subj, (counts.get(subj) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [tabScopedCourses]);

  // Reset subject filter cleanly if switching to My Basket drops that subject
  useEffect(() => {
    if (
      subjectFilter !== 'ALL' &&
      !subjectCounts.some(([subj]) => subj === subjectFilter)
    ) {
      setSubjectFilter('ALL');
    }
  }, [subjectFilter, subjectCounts]);

  const filteredCourses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tabScopedCourses.filter((c) => {
      if (subjectFilter !== 'ALL') {
        const subj = (c.subject || c.courseCode.split(' ')[0] || '').toUpperCase();
        if (subj !== subjectFilter) return false;
      }
      if (!q) return true;
      return (
        c.courseCode.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.activities.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [tabScopedCourses, subjectFilter, searchQuery]);

  // Split selected courses cleanly to the top when viewing ALL
  const { selectedList, catalogList } = useMemo(() => {
    if (viewFilter === 'SELECTED') {
      return { selectedList: filteredCourses, catalogList: [] as Course[] };
    }
    const sel: Course[] = [];
    const rest: Course[] = [];
    for (const c of filteredCourses) {
      if (selectedSet.has(c.courseCode)) sel.push(c);
      else rest.push(c);
    }
    return { selectedList: sel, catalogList: rest };
  }, [filteredCourses, selectedSet, viewFilter]);

  const renderCourseCard = (course: Course) => {
    const isSelected = selectedSet.has(course.courseCode);
    const isInspecting = inspectingCourseCode === course.courseCode;
    const lockedId = rules.lockedBundles[course.courseCode] ?? '';
    const lockedBundle = lockedId
      ? course.bundles.find((b) => b.bundleId === lockedId)
      : undefined;
    const allowedActs = rules.allowedActivities[course.courseCode] ?? [];
    const excludedCount = course.bundles.filter((b) =>
      excludedSet.has(b.bundleId),
    ).length;

    return (
      <div
        key={course.courseCode}
        className={`group rounded-xl border transition-all ${
          isInspecting
            ? 'border-indigo-400 bg-indigo-950/35 ring-1 ring-indigo-400/40'
            : isSelected
              ? 'border-indigo-500/45 bg-indigo-950/20 hover:border-indigo-400/70'
              : 'border-slate-800/90 bg-slate-950/50 hover:border-slate-700 hover:bg-slate-950/80'
        }`}
      >
        <div className="flex items-start gap-2 p-2.5">
          {/* Explicit Add button for unselected catalog courses */}
          {!isSelected && (
            <button
              type="button"
              onClick={() => onToggleCourse(course.courseCode)}
              aria-pressed={false}
              aria-label={`Select ${course.courseCode}`}
              title={`Add ${course.courseCode} to basket`}
              className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-slate-600 bg-slate-900 text-slate-300 hover:border-indigo-400 hover:bg-indigo-600 hover:text-white transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          )}

          {/* Clicking a Basket course body ALWAYS opens Sections (never removes it!) */}
          <button
            type="button"
            onClick={() => onInspectCourse(course.courseCode)}
            aria-label={`Open ${course.courseCode} details`}
            title={
              isSelected
                ? `Click to inspect ${course.courseCode} sections (won't remove from basket)`
                : `Inspect ${course.courseCode} sections`
            }
            className="flex-1 min-w-0 text-left space-y-1"
          >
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
                {course.isAcademic ? 'Acad' : 'Non-Acad'}
              </span>
              <span className="text-[11px] text-slate-400">
                {course.units}u · {course.bundles.length} sec
              </span>
            </div>

            <p className="truncate text-[11px] text-slate-300">
              {course.title || 'Untitled Course'}
            </p>

            {/* Non-blocking Prerequisite Chip */}
            {course.prerequisites.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/10 border border-sky-500/25 px-1.5 py-0.5 text-[10px] text-sky-300">
                  <Info className="h-2.5 w-2.5 shrink-0" />
                  Prereq: {course.prerequisites.join(', ')}
                </span>
              </div>
            )}

            {/* Active Section Overrides Summary */}
            {(lockedBundle || allowedActs.length > 0 || excludedCount > 0) && (
              <div className="flex flex-wrap gap-1 pt-0.5 text-[10px]">
                {lockedBundle && (
                  <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 text-amber-200">
                    <Lock className="h-2.5 w-2.5" />
                    {lockedBundle.displaySection}
                  </span>
                )}
                {allowedActs.length > 0 && (
                  <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 text-emerald-200">
                    {allowedActs.length === 1
                      ? allowedActs[0]
                      : `${allowedActs.length} activities`}
                  </span>
                )}
                {excludedCount > 0 && (
                  <span className="rounded bg-rose-500/15 border border-rose-500/30 px-1.5 py-0.5 text-rose-200">
                    {excludedCount} excluded
                  </span>
                )}
              </div>
            )}
          </button>

          {/* Right Controls: Sections Drawer + Dedicated Remove (for basket items) */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onInspectCourse(course.courseCode)}
              aria-label={`Configure ${course.courseCode} sections and activities`}
              title="Inspect & pick sections"
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                isInspecting
                  ? 'border-indigo-400 bg-indigo-500 text-white'
                  : 'border-slate-700/80 bg-slate-900 text-slate-300 hover:border-indigo-500/60 hover:bg-slate-800 hover:text-indigo-200'
              }`}
            >
              <SlidersHorizontal className="h-3 w-3" />
              <ChevronRight className="h-3 w-3" />
            </button>

            {isSelected && (
              <button
                type="button"
                onClick={() => onToggleCourse(course.courseCode)}
                aria-label={`Remove ${course.courseCode} from basket`}
                title={`Remove ${course.courseCode} from basket`}
                className="rounded-lg border border-transparent p-1 text-slate-500 hover:border-rose-500/40 hover:bg-rose-950/40 hover:text-rose-300 transition-colors"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <section
      aria-label="Course Selector"
      className="flex flex-col h-full rounded-2xl border border-slate-800 bg-slate-900/70 overflow-hidden"
    >
      {/* Top Sticky Panel Header */}
      <div className="border-b border-slate-800/80 p-3.5 space-y-3 bg-slate-900/90">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen className="h-4 w-4 text-indigo-400 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-100 truncate">
              Courses
            </h2>
          </div>

          <div className="flex items-center gap-1.5">
            <span
              aria-label="Academic units total"
              className="rounded-full bg-indigo-500/15 border border-indigo-500/30 px-2 py-0.5 text-[11px] font-medium text-indigo-200"
            >
              Acad: {academicUnits}u
            </span>
            <span
              aria-label="Non-academic units total"
              className="rounded-full bg-teal-500/15 border border-teal-500/30 px-2 py-0.5 text-[11px] font-medium text-teal-200"
            >
              Non-Acad: {nonAcademicUnits}u
            </span>
            {onCollapseSidebar && (
              <button
                type="button"
                onClick={onCollapseSidebar}
                aria-label="Collapse courses sidebar"
                title="Collapse courses sidebar"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* All vs My Basket Segmented Tabs */}
        {courses.length > 0 && (
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-950 p-1 border border-slate-800/80">
            <button
              type="button"
              onClick={() => setViewFilter('ALL')}
              className={`rounded-lg py-1 text-xs font-semibold transition-colors ${
                viewFilter === 'ALL'
                  ? 'bg-slate-800 text-slate-100 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              All Catalog ({courses.length})
            </button>
            <button
              type="button"
              onClick={() => setViewFilter('SELECTED')}
              className={`rounded-lg py-1 text-xs font-semibold transition-colors ${
                viewFilter === 'SELECTED'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              My Basket ({selectedCourseCodes.length})
            </button>
          </div>
        )}

        {/* Search Input */}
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

        {/* Subject / Department Filter Chips (Scoped strictly to Basket when in My Basket!) */}
        {subjectCounts.length >= 2 && (
          <div
            aria-label="Filter by subject"
            className="flex gap-1 overflow-x-auto pb-0.5"
          >
            <button
              type="button"
              onClick={() => setSubjectFilter('ALL')}
              className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                subjectFilter === 'ALL'
                  ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                  : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
              }`}
            >
              All ({tabScopedCourses.length})
            </button>
            {subjectCounts.map(([subj, count]) => (
              <button
                key={subj}
                type="button"
                onClick={() =>
                  setSubjectFilter(subjectFilter === subj ? 'ALL' : subj)
                }
                className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                  subjectFilter === subj
                    ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                }`}
              >
                {subj} ({count})
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Scrollable Course List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {courses.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 p-5 text-center text-xs text-slate-400">
            No courses imported yet. Drop a JSON catalog file or load the sample catalog to
            begin.
          </p>
        ) : filteredCourses.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">
            {viewFilter === 'SELECTED' && selectedCourseCodes.length === 0
              ? 'Your basket is empty. Switch to All Catalog and click + to add courses.'
              : 'No courses match your current search or subject filter.'}
          </p>
        ) : (
          <>
            {selectedList.length > 0 && (
              <div className="space-y-2">
                {viewFilter === 'ALL' && (
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
                      In Basket ({selectedList.length})
                    </span>
                    <span className="text-[10px] text-slate-500">
                      Click course to view sections
                    </span>
                  </div>
                )}
                {selectedList.map(renderCourseCard)}
              </div>
            )}

            {catalogList.length > 0 && (
              <div className="space-y-2">
                {selectedList.length > 0 && (
                  <div className="px-1 pt-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Available Catalog ({catalogList.length})
                    </span>
                  </div>
                )}
                {catalogList.map(renderCourseCard)}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
