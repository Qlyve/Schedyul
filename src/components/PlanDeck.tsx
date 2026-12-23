import { useState, type ChangeEvent } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Check,
  Download,
  GitCompare,
  Layers,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import type { PlanSlotName } from '../hooks/useWorkspace.ts';
import type {
  GeneratedSchedule,
  SchedulePlan,
  SolverOutput,
} from '../types/index.ts';
import { formatDurationMinutes } from './timeUtils.ts';

export interface PlanDeckProps {
  solverOutput: SolverOutput | null;
  selectedCandidate: GeneratedSchedule | null;
  savedPlans: SchedulePlan[];
  activePlan: SchedulePlan | null;
  planA: SchedulePlan | null;
  activeSchedule: GeneratedSchedule | null;
  panicSwapOutput: SolverOutput | null;
  isPanicSolving: boolean;
  onSelectCandidate: (scheduleId: string) => void;
  onSavePlanSlot: (slotName: PlanSlotName, schedule: GeneratedSchedule) => void;
  onSetActivePlan: (planId: string | null) => void;
  onDeletePlan: (planId: string) => void;
  onFindPanicSwaps: (failedBundleIds: string[]) => Promise<SolverOutput>;
  onClearPanicSwaps: () => void;
  onApplyPanicReplacement: (
    schedule: GeneratedSchedule,
    failedBundleIds: string[],
  ) => void;
  onApplyRelaxation: (ruleKey: string) => void;
  onExportBackupJson: () => string;
  onImportBackupJson: (jsonText: string) => void;
}

const PLAN_SLOTS: readonly PlanSlotName[] = ['Plan A', 'Plan B', 'Plan C'];

function formatSimilarityPct(sim: number | undefined): string {
  if (sim === undefined) return '';
  return `${Math.round(sim * 100)}%`;
}

export function PlanDeck({
  solverOutput,
  selectedCandidate,
  savedPlans,
  activePlan,
  planA,
  activeSchedule,
  panicSwapOutput,
  isPanicSolving,
  onSelectCandidate,
  onSavePlanSlot,
  onSetActivePlan,
  onDeletePlan,
  onFindPanicSwaps,
  onClearPanicSwaps,
  onApplyPanicReplacement,
  onApplyRelaxation,
  onExportBackupJson,
  onImportBackupJson,
}: PlanDeckProps) {
  const [isPanicDrawerOpen, setIsPanicDrawerOpen] = useState(false);
  const [closedBundleIds, setClosedBundleIds] = useState<string[]>([]);
  const [backupPasteOpen, setBackupPasteOpen] = useState(false);
  const [backupJsonText, setBackupJsonText] = useState('');
  const [backupError, setBackupError] = useState<string | null>(null);
  const [backupSuccess, setBackupSuccess] = useState<string | null>(null);

  const openPanicDrawer = () => {
    setClosedBundleIds([]);
    onClearPanicSwaps();
    setIsPanicDrawerOpen(true);
  };

  const closePanicDrawer = () => {
    setIsPanicDrawerOpen(false);
    onClearPanicSwaps();
  };

  const toggleClosedBundle = (bundleId: string) => {
    setClosedBundleIds((prev) =>
      prev.includes(bundleId)
        ? prev.filter((id) => id !== bundleId)
        : [...prev, bundleId],
    );
  };

  const handleSearchReplacements = async () => {
    if (closedBundleIds.length === 0) return;
    await onFindPanicSwaps(closedBundleIds);
  };

  const handleDownloadBackup = () => {
    setBackupError(null);
    const json = onExportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `schedyul-backup-${new Date().toISOString().slice(0, 10)}.schedyul.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setBackupSuccess('Exported .schedyul.json backup.');
  };

  const handleImportBackupFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupError(null);
    setBackupSuccess(null);
    try {
      const text = await file.text();
      onImportBackupJson(text);
      setBackupSuccess(`Restored workspace from ${file.name}.`);
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Failed to import backup.');
    } finally {
      e.target.value = '';
    }
  };

  const handleImportBackupPaste = () => {
    setBackupError(null);
    setBackupSuccess(null);
    try {
      onImportBackupJson(backupJsonText);
      setBackupJsonText('');
      setBackupPasteOpen(false);
      setBackupSuccess('Restored workspace from pasted backup JSON.');
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Invalid backup JSON.');
    }
  };

  // Diff comparison target: if activeSchedule differs from Plan A and Plan A exists
  const showDiffAgainstPlanA =
    planA !== null &&
    activeSchedule !== null &&
    activePlan?.id !== planA.id &&
    activeSchedule.similarityToReference !== undefined;

  return (
    <section
      aria-label="Plan Deck and Backups"
      className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-4"
    >
      {/* Top Bar: Plan A / B / C Slots + Panic Swap Trigger + Backup Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-amber-400" />
          <h2 className="text-sm font-semibold text-slate-100">
            Plan A / B / C Deck
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeSchedule && (
            <button
              type="button"
              onClick={openPanicDrawer}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/50 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 transition-colors"
            >
              <AlertOctagon className="h-3.5 w-3.5 text-rose-400" />
              Section Closed!
            </button>
          )}

          <button
            type="button"
            onClick={handleDownloadBackup}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5 text-emerald-400" />
            Export .schedyul.json
          </button>

          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer">
            <Upload className="h-3.5 w-3.5 text-indigo-400" />
            <span>Import Backup</span>
            <input
              type="file"
              aria-label="Import backup file"
              accept=".json,.schedyul.json,application/json"
              onChange={handleImportBackupFile}
              className="sr-only"
            />
          </label>

          <button
            type="button"
            onClick={() => setBackupPasteOpen((v) => !v)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            {backupPasteOpen ? 'Hide Paste' : 'Paste Backup'}
          </button>
        </div>
      </div>

      {backupError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
        >
          {backupError}
        </div>
      )}
      {backupSuccess && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
          {backupSuccess}
        </div>
      )}

      {backupPasteOpen && (
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2">
          <textarea
            aria-label="Paste schedyul backup JSON"
            rows={4}
            value={backupJsonText}
            onChange={(e) => setBackupJsonText(e.target.value)}
            placeholder='{"format":"schedyul-backup","schemaVersion":1,...}'
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-200"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={handleImportBackupPaste}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              Restore Backup JSON
            </button>
          </div>
        </div>
      )}

      {/* Save-as-Plan A / B / C Bar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {PLAN_SLOTS.map((slotName) => {
          const saved = savedPlans.find((p) => p.name === slotName) ?? null;
          const isActive = saved !== null && activePlan?.id === saved.id;
          const simText =
            saved && slotName !== 'Plan A' && saved.schedule.similarityToReference !== undefined
              ? formatSimilarityPct(saved.schedule.similarityToReference)
              : null;

          return (
            <div
              key={slotName}
              className={`rounded-xl border p-3 space-y-2 transition-colors ${
                isActive
                  ? 'border-amber-400/70 bg-amber-500/10'
                  : 'border-slate-800 bg-slate-950/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-100">{slotName}</span>
                  {simText && (
                    <span className="rounded bg-indigo-500/20 border border-indigo-500/30 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-200">
                      {simText} match to A
                    </span>
                  )}
                </div>
                {saved && (
                  <button
                    type="button"
                    onClick={() => onDeletePlan(saved.id)}
                    aria-label={`Delete ${slotName}`}
                    className="text-slate-500 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {saved ? (
                <div className="space-y-2">
                  <div className="text-[11px] text-slate-300">
                    {saved.schedule.bundles.length} courses · Free:{' '}
                    {saved.schedule.metrics.freeDays.join(', ') || 'None'} · Gaps:{' '}
                    {formatDurationMinutes(saved.schedule.metrics.totalGapMinutes)}
                  </div>
                  {slotName !== 'Plan A' &&
                    saved.schedule.changedCoursesFromReference &&
                    saved.schedule.changedCoursesFromReference.length > 0 && (
                      <div className="text-[10px] text-amber-300">
                        Changed vs Plan A:{' '}
                        {saved.schedule.changedCoursesFromReference.join(', ')}
                      </div>
                    )}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSetActivePlan(saved.id)}
                      className={`flex-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                        isActive
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                      }`}
                    >
                      {isActive ? 'Viewing' : `View ${slotName}`}
                    </button>
                    {activeSchedule && !isActive && (
                      <button
                        type="button"
                        onClick={() => onSavePlanSlot(slotName, activeSchedule)}
                        className="rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                      >
                        Overwrite
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-[11px] text-slate-500">Empty slot</p>
                  <button
                    type="button"
                    disabled={!activeSchedule}
                    onClick={() =>
                      activeSchedule && onSavePlanSlot(slotName, activeSchedule)
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Save as {slotName}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Plan A Diff Comparison Panel */}
      {showDiffAgainstPlanA && planA && activeSchedule && (
        <div
          aria-label="Comparison against Plan A"
          className="rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-3 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-indigo-200">
              <GitCompare className="h-4 w-4 text-indigo-400" />
              <span>
                Diff vs Plan A ({formatSimilarityPct(activeSchedule.similarityToReference)}{' '}
                match)
              </span>
            </div>
            <span className="text-[11px] text-slate-300">
              {activeSchedule.changedCoursesFromReference?.length
                ? `Changed: ${activeSchedule.changedCoursesFromReference.join(', ')}`
                : 'Identical sections to Plan A'}
            </span>
          </div>

          {activeSchedule.changedCoursesFromReference &&
            activeSchedule.changedCoursesFromReference.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                {activeSchedule.changedCoursesFromReference.map((code) => {
                  const refBundle = planA.schedule.bundles.find(
                    (b) => b.courseCode === code,
                  );
                  const curBundle = activeSchedule.bundles.find(
                    (b) => b.courseCode === code,
                  );
                  return (
                    <div
                      key={code}
                      className="rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1 text-slate-200"
                    >
                      <strong className="text-indigo-300">{code}:</strong>{' '}
                      <span className="text-slate-400">
                        {refBundle?.displaySection ?? '—'}
                      </span>{' '}
                      &rarr;{' '}
                      <span className="text-amber-200 font-semibold">
                        {curBundle?.displaySection ?? '—'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
        </div>
      )}

      {/* Ranked Candidate Schedules Browser */}
      {solverOutput && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-200">
              Generated Candidates ({solverOutput.schedules.length} shown of{' '}
              {solverOutput.totalValidFound} valid
              {solverOutput.truncated ? ', search cap reached' : ''})
            </span>
            <span className="text-[11px] text-slate-400">
              Solved in {solverOutput.elapsedMs.toFixed(1)} ms ({solverOutput.engine})
            </span>
          </div>

          {solverOutput.schedules.length > 0 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {solverOutput.schedules.map((cand, idx) => {
                const isViewing =
                  !activePlan && selectedCandidate?.id === cand.id;
                return (
                  <button
                    key={cand.id}
                    type="button"
                    onClick={() => onSelectCandidate(cand.id)}
                    aria-pressed={isViewing}
                    className={`min-w-[190px] shrink-0 rounded-xl border p-2.5 text-left transition-colors ${
                      isViewing
                        ? 'border-indigo-400 bg-indigo-500/15'
                        : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-xs">
                      <span className="font-bold text-slate-100">Option #{idx + 1}</span>
                      <span className="font-mono text-[11px] text-amber-300">
                        {cand.score}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-300">
                      Free: {cand.metrics.freeDays.join(', ') || 'None'}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Gaps: {formatDurationMinutes(cand.metrics.totalGapMinutes)} · Labs/d:{' '}
                      {cand.metrics.maxDailyLabs}
                    </div>
                    {cand.matchedPriorityRanks && cand.matchedPriorityRanks.length > 0 && (
                      <div className="mt-1 text-[10px] font-semibold text-emerald-300">
                        Priorities:{' '}
                        {cand.matchedPriorityRanks.map((r) => `#${r}`).join(', ')}
                      </div>
                    )}
                    {cand.similarityToReference !== undefined && (
                      <div className="mt-1 text-[10px] font-semibold text-indigo-300">
                        {formatSimilarityPct(cand.similarityToReference)} match to Plan A
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* "Section Closed!" Panic-Swap Drawer */}
      {isPanicDrawerOpen && activeSchedule && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-end bg-slate-950/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Section Closed Panic-Swap Drawer"
        >
          <div className="h-full w-full max-w-lg overflow-y-auto border-l border-slate-800 bg-slate-900 p-6 text-slate-100 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <AlertOctagon className="h-5 w-5 text-rose-400" />
                <div>
                  <h3 className="text-base font-semibold">
                    Section Closed! Panic-Swap Finder
                  </h3>
                  <p className="text-xs text-slate-400">
                    Check off closed sections to find minimal-diff valid replacements.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closePanicDrawer}
                aria-label="Close panic-swap drawer"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Select Closed Sections */}
            <div className="space-y-2">
              <span className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                1. Mark Closed Section(s)
              </span>
              <div className="space-y-1.5">
                {activeSchedule.bundles.map((bundle) => {
                  const checked = closedBundleIds.includes(bundle.bundleId);
                  return (
                    <label
                      key={bundle.bundleId}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs cursor-pointer ${
                        checked
                          ? 'border-rose-500/60 bg-rose-950/30 text-rose-100'
                          : 'border-slate-800 bg-slate-950/70 text-slate-200'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleClosedBundle(bundle.bundleId)}
                          className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-rose-500"
                        />
                        <span className="font-bold">{bundle.courseCode}</span>
                        <span>({bundle.displaySection})</span>
                        {bundle.activity && (
                          <span className="text-teal-300">{bundle.activity}</span>
                        )}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {bundle.availableSeats}/{bundle.maxSeats} seats
                      </span>
                    </label>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={closedBundleIds.length === 0 || isPanicSolving}
                onClick={handleSearchReplacements}
                className="w-full rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {isPanicSolving
                  ? 'Searching Replacements...'
                  : 'Find Closest Replacements'}
              </button>
            </div>

            {/* Replacement Results or Diagnostics */}
            {panicSwapOutput && (
              <div className="space-y-3 border-t border-slate-800 pt-4">
                <span className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                  2. Replacement Options ({panicSwapOutput.schedules.length})
                </span>

                {panicSwapOutput.schedules.length === 0 ? (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 space-y-2.5">
                    <div className="flex items-start gap-2 text-xs text-amber-200">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                      <div>
                        <p className="font-semibold">
                          No replacement schedules match your current rules.
                        </p>
                        <p className="text-[11px] text-amber-200/80">
                          {panicSwapOutput.diagnostics.length > 0
                            ? 'Relaxing one of these rules can unlock replacements:'
                            : 'No remaining open sections fit without a direct time conflict.'}
                        </p>
                      </div>
                    </div>
                    {panicSwapOutput.diagnostics.map((d) => (
                      <div
                        key={d.ruleKey}
                        className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/20 bg-slate-950/60 px-2.5 py-2 text-[11px]"
                      >
                        <div>
                          <div className="font-semibold text-amber-100">
                            {d.label} (+{d.unlockedCount})
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {d.description}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            closePanicDrawer();
                            onApplyRelaxation(d.ruleKey);
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded-md bg-amber-500/20 border border-amber-400/40 px-2 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30"
                        >
                          <Wrench className="h-3 w-3" />
                          Relax
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {panicSwapOutput.schedules.map((rep, idx) => (
                      <div
                        key={rep.id}
                        className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-slate-100">
                            Replacement #{idx + 1}
                          </span>
                          {rep.similarityToReference !== undefined && (
                            <span className="rounded bg-indigo-500/20 border border-indigo-500/30 px-2 py-0.5 text-[11px] font-semibold text-indigo-200">
                              {formatSimilarityPct(rep.similarityToReference)} preserved
                            </span>
                          )}
                        </div>

                        {rep.changedCoursesFromReference &&
                          rep.changedCoursesFromReference.length > 0 && (
                            <div className="text-[11px] text-amber-300">
                              Changed: {rep.changedCoursesFromReference.join(', ')}
                            </div>
                          )}

                        <div className="flex flex-wrap gap-1 text-[11px]">
                          {rep.bundles.map((b) => (
                            <span
                              key={b.bundleId}
                              className="rounded bg-slate-900 border border-slate-800 px-1.5 py-0.5 text-slate-300"
                            >
                              {b.courseCode} {b.displaySection}
                            </span>
                          ))}
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            onApplyPanicReplacement(rep, closedBundleIds);
                            closePanicDrawer();
                          }}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Apply Replacement
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
