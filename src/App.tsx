import { useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Database,
  Play,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  BatchImporter,
  CourseSelector,
  PlanDeck,
  RuleSidebar,
  TimetableGrid,
} from './components/index.ts';
import { useWorkspace, type UseWorkspaceOptions } from './hooks/index.ts';

export type AppProps = UseWorkspaceOptions;

export default function App(props: AppProps = {}) {
  const ws = useWorkspace(props);
  const [isImporterOpen, setIsImporterOpen] = useState(false);

  const activeLabel = ws.activePlan
    ? ws.activePlan.name
    : ws.selectedCandidate
      ? 'Candidate Preview'
      : undefined;

  const handleGenerate = () => {
    void ws.solveSchedules();
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/90 backdrop-blur px-4 sm:px-6 py-3">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
              <Calendar className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold tracking-tight">Schedyul</h1>
              <p className="text-[11px] text-slate-400">
                Offline-First BYOD Course Scheduler &amp; Plan A/B/C Toolkit
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              Zero-Data BYOD (Local Only)
            </span>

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
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <Play className="h-3.5 w-3.5" />
              {ws.isSolving ? 'Generating...' : 'Generate Schedules'}
            </button>
          </div>
        </div>
      </header>

      {/* Error Alert */}
      {ws.errorMessage && (
        <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-4">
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

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 grid grid-cols-1 lg:grid-cols-[360px_minmax(0,1fr)] gap-5 items-start">
        {/* Left Sidebar: Course Selector + Rule Builder */}
        <aside className="space-y-4">
          <CourseSelector
            courses={ws.catalogCoursesList}
            selectedCourseCodes={ws.workspace.selectedCourseCodes}
            rules={ws.workspace.activeRules}
            onToggleCourse={ws.toggleCourseSelection}
            onSetAllowedActivities={ws.setAllowedActivities}
            onLockBundle={ws.lockBundle}
            onToggleExcludeBundle={ws.toggleExcludeBundle}
          />

          <RuleSidebar
            rules={ws.workspace.activeRules}
            ruleTemplates={ws.workspace.ruleTemplates}
            courses={ws.catalogCoursesList}
            solverOutput={ws.solverOutput}
            onUpdateRules={ws.updateRules}
            onApplyTemplate={ws.applyRuleTemplate}
            onSaveCustomTemplate={ws.saveCustomRuleTemplate}
            onDeleteTemplate={ws.deleteRuleTemplate}
            onApplyRelaxation={(ruleKey) => {
              void ws.applyDiagnosticRelaxation(ruleKey);
            }}
          />
        </aside>

        {/* Main Workspace: Empty Quickstart + Timetable Grid + Plan Deck */}
        <div className="space-y-5 min-w-0">
          {ws.catalogCoursesList.length === 0 && (
            <div className="rounded-2xl border border-indigo-500/30 bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950/40 p-6 space-y-4">
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-widest text-indigo-400">
                  Zero-Data BYOD Workspace
                </p>
                <h2 className="text-xl font-bold tracking-tight text-slate-100">
                  Import your course snapshots or explore with synthetic sample data
                </h2>
                <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
                  All parsing, constraint solving, and schedule storage happen strictly inside
                  your browser via IndexedDB. No external servers, trackers, or institution
                  identifiers are stored.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => ws.loadSampleCatalogData()}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors"
                >
                  <Sparkles className="h-4 w-4" />
                  Load Sample Catalog
                </button>
                <button
                  type="button"
                  onClick={() => setIsImporterOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors"
                >
                  <Database className="h-4 w-4 text-indigo-400" />
                  Paste / Upload JSON Catalog
                </button>
              </div>
            </div>
          )}

          <TimetableGrid
            schedule={ws.activeSchedule}
            activeLabel={activeLabel}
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
        </div>
      </main>

      <BatchImporter
        isOpen={isImporterOpen}
        onClose={() => setIsImporterOpen(false)}
        onImportJson={ws.importRawJson}
        onLoadSampleCatalog={ws.loadSampleCatalogData}
        onClearCatalog={ws.clearCatalog}
        lastReport={ws.lastImportReport}
        existingWatchlist={ws.workspace.catalog.watchlist}
        courseCount={ws.catalogCoursesList.length}
      />
    </div>
  );
}
