import { useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronRight,
  Info,
  Lock,
  PanelLeftClose,
  Search,
  SlidersHorizontal,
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

  const subjects = useMemo(() => {
    const set = new Set<string>();
    for (const c of courses) {
      const subj = c.subject || c.courseCode.split(' ')[0];
      if (subj) set.add(subj.toUpperCase());
    }
    return Array.from(set).sort();
  }, [courses]);

  const filteredCourses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return courses.filter((c) => {
      if (viewFilter === 'SELECTED' && !selectedSet.has(c.courseCode)) {
        return false;
      }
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
  }, [courses, viewFilter, selectedSet, subjectFilter, searchQuery]);

  // Split selected courses cleanly to the top when viewing ALL without a search query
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
        <div className="flex items-start gap-2.5 p-2.5">
          {/* Course Select Checkbox Button */}
          <button
            type="button"
            onClick={() => onToggleCourse(course.courseCode)}
            aria-pressed={isSelected}
            aria-label={`Select ${course.courseCode}`}
            className="flex flex-1 items-start gap-2.5 text-left min-w-0"
          >
            <span
              className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                isSelected
                  ? 'border-indigo-400 bg-indigo-500 text-white'
                  : 'border-slate-600 bg-slate-900 group-hover:border-slate-500'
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
            </div>
          </button>

          {/* Dedicated Section Inspector Drawer Trigger (Always Easy to Reach!) */}
          <button
            type="button"
            onClick={() => onInspectCourse(course.courseCode)}
            aria-label={`Configure ${course.courseCode} sections and activities`}
            title="Inspect & pick sections in wide drawer"
            className={`shrink-0 inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors ${
              isInspecting
                ? 'border-indigo-400 bg-indigo-500 text-white'
                : 'border-slate-700/80 bg-slate-900 text-slate-300 hover:border-indigo-500/60 hover:bg-slate-800 hover:text-indigo-200'
            }`}
          >
            <SlidersHorizontal className="h-3 w-3" />
            <span className="hidden sm:inline">Sections</span>
            <ChevronRight className="h-3 w-3" />
          </button>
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

        {/* All vs Selected Segmented Tabs */}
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

        {/* Department / Subject Filter Chips (Huge Help for 40+ Courses) */}
        {subjects.length >= 2 && (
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
              All Depts
            </button>
            {subjects.map((subj) => (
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
                {subj}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Scrollable Course List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {courses.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-800 bg-slate-950/40 p-5 text-center text-xs text-slate-400">
            No courses imported yet. Import JSON or load the synthetic sample catalog to
            begin.
          </p>
        ) : filteredCourses.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">
            No courses match your current search or department filter.
          </p>
        ) : (
          <>
            {selectedList.length > 0 && (
              <div className="space-y-2">
                {viewFilter === 'ALL' && (
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
                      Selected Basket ({selectedList.length})
                    </span>
                    <span className="text-[10px] text-slate-500">
                      Click &ldquo;Sections&rdquo; to pick/pin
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
                      Other Catalog Courses ({catalogList.length})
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
