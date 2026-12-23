import { useMemo, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Calendar,
  Database,
  FileUp,
  Filter,
  PanelLeftOpen,
  PanelRightOpen,
  Play,
  ShieldCheck,
  Sliders,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import {
  BasketSectionExplorer,
  BatchImporter,
  countActiveRules,
  CourseSelector,
  PlanDeck,
  RuleSidebar,
  SectionInspectorDrawer,
  TimetableGrid,
} from './components/index.ts';
import { useWorkspace, type UseWorkspaceOptions } from './hooks/index.ts';
import type { EnrollableBundle, SlotPriorityRule } from './types/index.ts';

export type AppProps = UseWorkspaceOptions;

export default function App(props: AppProps = {}) {
  const ws = useWorkspace(props);
  const [isImporterOpen, setIsImporterOpen] = useState(false);
  const [isCoursesOpen, setIsCoursesOpen] = useState(true);
  const [isRulesOpen, setIsRulesOpen] = useState(true);
  const [centerView, setCenterView] = useState<'timetable' | 'explorer'>('timetable');
  const [inspectingCourseCode, setInspectingCourseCode] = useState<string | null>(null);
  const [hoveredBundle, setHoveredBundle] = useState<EnrollableBundle | null>(null);
  const [isQuickDropDragging, setIsQuickDropDragging] = useState(false);

  const activeLabel = ws.activePlan
    ? ws.activePlan.name
    : ws.selectedCandidate
      ? 'Candidate Preview'
      : undefined;

  const inspectingCourse = useMemo(
    () =>
      inspectingCourseCode
        ? ws.catalogCoursesList.find((c) => c.courseCode === inspectingCourseCode) ?? null
        : null,
    [inspectingCourseCode, ws.catalogCoursesList],
  );

  const activeRulesCount = useMemo(
    () => countActiveRules(ws.workspace.activeRules),
    [ws.workspace.activeRules],
  );

  const hasEmptySolverResult =
    ws.solverOutput !== null && ws.solverOutput.schedules.length === 0;

  const totalBasketSections = useMemo(
    () => ws.selectedCourses.reduce((sum, c) => sum + c.bundles.length, 0),
    [ws.selectedCourses],
  );

  const handleGenerate = () => {
    setCenterView('timetable');
    void ws.solveSchedules();
  };

  const handleAddBundlePriority = (courseCode: string, bundleId: string) => {
    ws.updateRules((prev) => {
      const existing = prev.priorityRules ?? [];
      if (
        existing.some(
          (r) =>
            r.enabled &&
            r.mode === 'BUNDLE' &&
            r.courseCode === courseCode &&
            r.preferredBundleId === bundleId,
        )
      ) {
        return prev;
      }
      const nextRule: SlotPriorityRule = {
        id: `prio-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        courseCode,
        mode: 'BUNDLE',
        preferredBundleId: bundleId,
        enabled: true,
      };
      return {
        ...prev,
        priorityRules: [...existing, nextRule],
      };
    });
  };

  const handleQuickDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsQuickDropDragging(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length === 0) return;
    try {
      const texts = await Promise.all(files.map((f) => f.text()));
      ws.importRawJson(texts, {});
    } catch {
      // Error surfaced via ws.errorMessage
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Navigation & Collapsible Workspace Controls */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/90 backdrop-blur px-4 sm:px-5 py-2.5">
        <div className="max-w-[1720px] mx-auto flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
              <Calendar className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight leading-tight">Schedyul</h1>
              <p className="text-[11px] text-slate-400">
                Offline-First BYOD Scheduler &amp; Plan A/B/C Toolkit
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              Zero-Data BYOD (Local Only)
            </span>

            {/* Collapsible Panel Toggles */}
            <div className="inline-flex items-center rounded-lg border border-slate-800 bg-slate-900/90 p-0.5">
              <button
                type="button"
                onClick={() => setIsCoursesOpen((v) => !v)}
                aria-pressed={isCoursesOpen}
                aria-label="Toggle courses sidebar"
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  isCoursesOpen
                    ? 'bg-slate-800 text-indigo-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>Courses ({ws.selectedCourses.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setIsRulesOpen((v) => !v)}
                aria-pressed={isRulesOpen}
                aria-label="Toggle rules sidebar"
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  isRulesOpen
                    ? 'bg-slate-800 text-indigo-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Sliders className="h-3.5 w-3.5" />
                <span>Rules ({activeRulesCount})</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIsImporterOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors"
            >
              <Database className="h-3.5 w-3.5 text-indigo-400" />
              Import Catalog
            </button>

            <button
              type="button"
              disabled={ws.selectedCourses.length === 0 || ws.isSolving}
              onClick={handleGenerate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shadow-sm shadow-indigo-500/20"
            >
              <Play className="h-3.5 w-3.5" />
              {ws.isSolving ? 'Generating...' : 'Generate Schedules'}
            </button>
          </div>
        </div>
      </header>

      {/* Error Alert */}
      {ws.errorMessage && (
        <div className="max-w-[1720px] w-full mx-auto px-4 sm:px-5 pt-3">
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-2.5 text-xs text-rose-200"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{ws.errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={ws.clearError}
              aria-label="Dismiss error"
              className="rounded p-1 text-rose-300 hover:bg-rose-900/40"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* 3-Pane Collapsible Workspace (Left Courses | Fluid Timetable Center | Right Rules) */}
      <main className="flex-1 max-w-[1720px] w-full mx-auto px-4 sm:px-5 py-4 flex flex-col lg:flex-row gap-4 items-stretch">
        {/* Left Collapsible Courses Sidebar or Slim Icon Rail */}
        {isCoursesOpen ? (
          <aside className="w-full lg:w-[300px] xl:w-[318px] shrink-0 lg:sticky lg:top-[68px] lg:h-[calc(100vh-84px)]">
            <CourseSelector
              courses={ws.catalogCoursesList}
              selectedCourseCodes={ws.workspace.selectedCourseCodes}
              rules={ws.workspace.activeRules}
              inspectingCourseCode={inspectingCourseCode}
              onToggleCourse={ws.toggleCourseSelection}
              onInspectCourse={(code) => setInspectingCourseCode(code)}
              onCollapseSidebar={() => setIsCoursesOpen(false)}
            />
          </aside>
        ) : (
          <aside className="hidden lg:flex flex-col items-center gap-3 w-12 shrink-0 rounded-2xl border border-slate-800 bg-slate-900/60 py-3 lg:sticky lg:top-[68px] lg:h-[calc(100vh-84px)]">
            <button
              type="button"
              onClick={() => setIsCoursesOpen(true)}
              aria-label="Expand courses sidebar"
              title="Expand Courses"
              className="rounded-lg p-2 text-indigo-300 hover:bg-slate-800 transition-colors"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
            <div className="flex flex-col items-center gap-1 text-[10px] font-bold text-slate-400">
              <BookOpen className="h-4 w-4 text-indigo-400" />
              <span>{ws.selectedCourses.length}</span>
            </div>
          </aside>
        )}

        {/* Fluid Center Stage: Drop-to-Import Quickstart + Diagnostics + Timetable + Plan Deck */}
        <div className="flex-1 min-w-0 space-y-4">
          {ws.catalogCoursesList.length === 0 && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (!isQuickDropDragging) setIsQuickDropDragging(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                setIsQuickDropDragging(false);
              }}
              onDrop={(e) => void handleQuickDrop(e)}
              className={`rounded-2xl border-2 border-dashed p-6 space-y-4 transition-colors ${
                isQuickDropDragging
                  ? 'border-indigo-400 bg-indigo-500/15'
                  : 'border-indigo-500/35 bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950/40'
              }`}
            >
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-widest text-indigo-400">
                  Zero-Data BYOD Workspace
                </p>
                <h2 className="text-xl font-bold tracking-tight text-slate-100">
                  Drop your compiled course .json file here to get started
                </h2>
                <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
                  All parsing, constraint solving, and schedule storage happen strictly inside
                  your browser via IndexedDB. Drag and drop your extracted{' '}
                  <code>.json</code> catalog file directly here, or explore with synthetic
                  sample data.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setIsImporterOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors"
                >
                  <FileUp className="h-4 w-4" />
                  Drop / Upload .json Catalog
                </button>
                <button
                  type="button"
                  onClick={() => ws.loadSampleCatalogData()}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors"
                >
                  <Sparkles className="h-4 w-4 text-indigo-400" />
                  Load Sample Catalog
                </button>
              </div>
            </div>
          )}

          {/* Show over-constraint diagnostics cleanly in center if Rules sidebar is collapsed */}
          {hasEmptySolverResult && !isRulesOpen && ws.solverOutput && (
            <div
              role="region"
              aria-label="Rule relaxation diagnostics"
              className="rounded-2xl border border-amber-500/40 bg-amber-950/30 p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-amber-200">
                  <AlertCircle className="h-4 w-4 text-amber-400 shrink-0" />
                  <span className="font-semibold">
                    No schedules satisfied all active rules.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsRulesOpen(true)}
                  className="text-xs font-medium text-indigo-300 hover:underline"
                >
                  Open Rules
                </button>
              </div>
              {ws.solverOutput.diagnostics.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {ws.solverOutput.diagnostics.map((diag) => (
                    <button
                      key={diag.ruleKey}
                      type="button"
                      onClick={() => void ws.applyDiagnosticRelaxation(diag.ruleKey)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/20 border border-amber-400/40 px-2.5 py-1.5 text-xs font-semibold text-amber-100 hover:bg-amber-500/30"
                    >
                      <Wrench className="h-3.5 w-3.5" />
                      Relax {diag.label} (+{diag.unlockedCount})
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Center View Switcher: Timetable & Plans vs Browse Basket Sections */}
          {ws.catalogCoursesList.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-1.5">
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setCenterView('timetable')}
                  aria-pressed={centerView === 'timetable'}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    centerView === 'timetable'
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-slate-100'
                  }`}
                >
                  <Calendar className="h-3.5 w-3.5" />
                  Timetable &amp; Plans
                </button>
                <button
                  type="button"
                  onClick={() => setCenterView('explorer')}
                  aria-pressed={centerView === 'explorer'}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    centerView === 'explorer'
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-slate-100'
                  }`}
                >
                  <Filter className="h-3.5 w-3.5" />
                  Browse Basket Sections ({totalBasketSections})
                </button>
              </div>
              <span className="hidden sm:inline text-[11px] text-slate-400 pr-2">
                {centerView === 'explorer'
                  ? 'Filter LAB/LEC by subject, day & time across your basket'
                  : `${ws.selectedCourses.length} course(s) in basket`}
              </span>
            </div>
          )}

          {centerView === 'explorer' ? (
            <BasketSectionExplorer
              selectedCourses={ws.selectedCourses}
              rules={ws.workspace.activeRules}
              onLockBundle={ws.lockBundle}
              onToggleExcludeBundle={ws.toggleExcludeBundle}
              onAddBundlePriority={handleAddBundlePriority}
              onInspectCourse={(code) => setInspectingCourseCode(code)}
            />
          ) : (
            <>
              <TimetableGrid
                schedule={ws.activeSchedule}
                coursesByCode={ws.workspace.catalog.courses}
                activeLabel={activeLabel}
                previewBundle={hoveredBundle}
                onSwapEquivalentBundle={ws.swapEquivalentBundle}
              />

              <PlanDeck
                solverOutput={ws.solverOutput}
                selectedCandidate={ws.selectedCandidate}
                savedPlans={ws.workspace.savedPlans}
                activePlan={ws.activePlan}
                planA={ws.planA}
                activeSchedule={ws.activeSchedule}
                panicSwapOutput={ws.panicSwapOutput}
                isPanicSolving={ws.isPanicSolving}
                onSelectCandidate={ws.selectCandidateSchedule}
                onSavePlanSlot={ws.savePlanSlot}
                onSetActivePlan={ws.setActivePlan}
                onDeletePlan={ws.deletePlan}
                onFindPanicSwaps={ws.findPanicSwaps}
                onClearPanicSwaps={ws.clearPanicSwaps}
                onApplyPanicReplacement={ws.applyPanicReplacement}
                onApplyRelaxation={(ruleKey) => {
                  void ws.applyDiagnosticRelaxation(ruleKey);
                }}
                onExportBackupJson={ws.exportBackupJson}
                onImportBackupJson={ws.importBackupJson}
              />
            </>
          )}
        </div>

        {/* Right Collapsible Rules Sidebar or Slim Icon Rail */}
        {isRulesOpen ? (
          <aside className="w-full lg:w-[292px] xl:w-[308px] shrink-0 lg:sticky lg:top-[68px] lg:h-[calc(100vh-84px)]">
            <RuleSidebar
              rules={ws.workspace.activeRules}
              courses={ws.catalogCoursesList}
              selectedCourseCodes={ws.workspace.selectedCourseCodes}
              solverOutput={ws.solverOutput}
              onUpdateRules={ws.updateRules}
              onApplyRelaxation={(ruleKey) => {
                void ws.applyDiagnosticRelaxation(ruleKey);
              }}
              onCollapseSidebar={() => setIsRulesOpen(false)}
            />
          </aside>
        ) : (
          <aside className="hidden lg:flex flex-col items-center gap-3 w-12 shrink-0 rounded-2xl border border-slate-800 bg-slate-900/60 py-3 lg:sticky lg:top-[68px] lg:h-[calc(100vh-84px)]">
            <button
              type="button"
              onClick={() => setIsRulesOpen(true)}
              aria-label="Expand rules sidebar"
              title="Expand Rules"
              className="rounded-lg p-2 text-indigo-300 hover:bg-slate-800 transition-colors"
            >
              <PanelRightOpen className="h-4 w-4" />
            </button>
            <div className="flex flex-col items-center gap-1 text-[10px] font-bold text-slate-400">
              <Sliders className="h-4 w-4 text-indigo-400" />
              <span>{activeRulesCount}</span>
            </div>
          </aside>
        )}
      </main>

      {/* Spacious Dedicated Section & Activity Inspector Slide-Over Drawer */}
      <SectionInspectorDrawer
        course={inspectingCourse}
        isSelected={
          inspectingCourse
            ? ws.workspace.selectedCourseCodes.includes(inspectingCourse.courseCode)
            : false
        }
        rules={ws.workspace.activeRules}
        onClose={() => {
          setHoveredBundle(null);
          setInspectingCourseCode(null);
        }}
        onToggleCourse={ws.toggleCourseSelection}
        onSetAllowedActivities={ws.setAllowedActivities}
        onLockBundle={ws.lockBundle}
        onToggleExcludeBundle={ws.toggleExcludeBundle}
        onAddBundlePriority={handleAddBundlePriority}
        onHoverBundle={setHoveredBundle}
      />

      {/* Simplified File-Drop Catalog Importer Modal */}
      <BatchImporter
        isOpen={isImporterOpen}
        onClose={() => setIsImporterOpen(false)}
        onImportJson={ws.importRawJson}
        onLoadSampleCatalog={ws.loadSampleCatalogData}
        onClearCatalog={ws.clearCatalog}
        lastReport={ws.lastImportReport}
        courseCount={ws.catalogCoursesList.length}
      />
    </div>
  );
}
