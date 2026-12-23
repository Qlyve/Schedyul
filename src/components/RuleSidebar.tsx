import { useMemo, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Clock,
  ListOrdered,
  PanelRightClose,
  Plus,
  Sliders,
  Trash2,
  Wrench,
} from 'lucide-react';
import { DAYS_OF_WEEK } from '../types/index.ts';
import type {
  Course,
  DayOfWeek,
  PriorityComponentScope,
  PriorityTargetMode,
  RuleSet,
  SlotPriorityRule,
  SolverOutput,
  TimeWindow,
} from '../types/index.ts';
import { DAY_LABELS, formatMinutes12h } from './timeUtils.ts';

export interface RuleSidebarProps {
  rules: RuleSet;
  courses: Course[];
  selectedCourseCodes?: string[];
  solverOutput: SolverOutput | null;
  onUpdateRules: (updater: Partial<RuleSet> | ((prev: RuleSet) => RuleSet)) => void;
  onApplyRelaxation: (ruleKey: string) => void;
  onCollapseSidebar?: () => void;
}

const TIME_OPTIONS: number[] = [];
for (let m = 360; m <= 1290; m += 30) {
  TIME_OPTIONS.push(m);
}

export function countActiveRules(rules: RuleSet): number {
  let count = 0;
  if (rules.earliestStartMinutes !== null) count += 1;
  if (rules.latestEndMinutes !== null) count += 1;
  if (rules.maxLabsPerDay !== null) count += 1;
  if (rules.noBackToBackLabs) count += 1;
  if (rules.blockedDays.length > 0) count += 1;
  if (rules.blockedWindows.some((w) => w.enabled)) count += 1;
  if (rules.minGapMinutes > 0) count += 1;
  if (rules.excludeConsentRequired) count += 1;
  if (rules.excludeFullSections) count += 1;
  if (rules.excludeTbaTimes) count += 1;
  count += (rules.priorityRules ?? []).filter((r) => r.enabled).length;
  return count;
}

interface AccordionGroupProps {
  title: string;
  badge?: string;
  isOpen: boolean;
  onToggle: () => void;
  children: ReactNode;
}

function AccordionGroup({
  title,
  badge,
  isOpen,
  onToggle,
  children,
}: AccordionGroupProps) {
  return (
    <div className="rounded-xl border border-slate-800/90 bg-slate-950/50 overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-slate-900/70 transition-colors"
      >
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
          {isOpen ? (
            <ChevronDown className="h-3.5 w-3.5 text-indigo-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
          )}
          {title}
        </span>
        {badge && (
          <span className="rounded-full bg-indigo-500/15 border border-indigo-500/30 px-2 py-0.5 text-[10px] font-semibold text-indigo-200">
            {badge}
          </span>
        )}
      </button>
      {isOpen && (
        <div className="border-t border-slate-800/80 px-3 py-3 space-y-3">{children}</div>
      )}
    </div>
  );
}

function formatPriorityRuleSummary(
  rule: SlotPriorityRule,
  coursesByCode: ReadonlyMap<string, Course>,
): string {
  if (rule.mode === 'BUNDLE') {
    const course = coursesByCode.get(rule.courseCode);
    const bundle = course?.bundles.find((b) => b.bundleId === rule.preferredBundleId);
    if (!bundle) return `Section ${rule.preferredBundleId ?? '—'}`;
    const slotDesc = bundle.slots
      .filter((s) => !s.isTba)
      .map(
        (s) =>
          `${s.componentType} ${s.days.join('/')} ${formatMinutes12h(
            s.startMinutes,
          )}–${formatMinutes12h(s.endMinutes)}`,
      )
      .join(', ');
    return `${bundle.displaySection}${bundle.activity ? ` (${bundle.activity})` : ''}${
      slotDesc ? ` · ${slotDesc}` : ''
    }`;
  }

  const scopeLabel =
    rule.componentScope === 'LEC'
      ? 'LEC'
      : rule.componentScope === 'LAB'
        ? 'LAB'
        : 'LEC & LAB';
  const daysText =
    rule.preferredDays && rule.preferredDays.length > 0
      ? rule.preferredDays.map((d) => DAY_LABELS[d]).join('/')
      : 'Any day';
  const timeText =
    rule.startMinutes != null && rule.endMinutes != null
      ? `${formatMinutes12h(rule.startMinutes)}–${formatMinutes12h(rule.endMinutes)}`
      : rule.startMinutes != null
        ? `After ${formatMinutes12h(rule.startMinutes)}`
        : rule.endMinutes != null
          ? `Before ${formatMinutes12h(rule.endMinutes)}`
          : 'Any time';

  return `${scopeLabel} · ${daysText} · ${timeText}`;
}

export function RuleSidebar({
  rules,
  courses,
  selectedCourseCodes = [],
  solverOutput,
  onUpdateRules,
  onApplyRelaxation,
  onCollapseSidebar,
}: RuleSidebarProps) {
  // Collapsible accordion group state
  const [openPriorities, setOpenPriorities] = useState(true);
  const [openTimeDays, setOpenTimeDays] = useState(true);
  const [openLabsSafety, setOpenLabsSafety] = useState(true);
  const [openWindows, setOpenWindows] = useState(false);

  // Ranked Priority creation form
  const [prioCourse, setPrioCourse] = useState('');
  const [prioMode, setPrioMode] = useState<PriorityTargetMode>('BUNDLE');
  const [prioBundleId, setPrioBundleId] = useState('');
  const [prioScope, setPrioScope] = useState<PriorityComponentScope>('ALL');
  const [prioDays, setPrioDays] = useState<DayOfWeek[]>([]);
  const [prioStart, setPrioStart] = useState<number | ''>(480); // 8:00 AM default
  const [prioEnd, setPrioEnd] = useState<number | ''>(720); // 12:00 PM default

  // Blocked window creation form
  const [newWindowLabel, setNewWindowLabel] = useState('Lunch');
  const [newWindowStart, setNewWindowStart] = useState(720);
  const [newWindowEnd, setNewWindowEnd] = useState(780);

  const coursesByCode = useMemo(() => {
    const map = new Map<string, Course>();
    for (const c of courses) map.set(c.courseCode, c);
    return map;
  }, [courses]);

  // Prioritize basket courses first in the priority picker dropdown
  const orderedPickerCourses = useMemo(() => {
    const selSet = new Set(selectedCourseCodes);
    return [...courses].sort((a, b) => {
      const aSel = selSet.has(a.courseCode) ? 0 : 1;
      const bSel = selSet.has(b.courseCode) ? 0 : 1;
      return aSel !== bSel ? aSel - bSel : a.courseCode.localeCompare(b.courseCode);
    });
  }, [courses, selectedCourseCodes]);

  const activePrioCourseObj = prioCourse ? coursesByCode.get(prioCourse) : undefined;
  const priorityRules = rules.priorityRules ?? [];

  const toggleBlockedDay = (day: DayOfWeek) => {
    onUpdateRules((prev) => {
      const exists = prev.blockedDays.includes(day);
      return {
        ...prev,
        blockedDays: exists
          ? prev.blockedDays.filter((d) => d !== day)
          : [...prev.blockedDays, day],
      };
    });
  };

  const addBlockedWindow = (label: string, startMinutes: number, endMinutes: number) => {
    if (endMinutes <= startMinutes) return;
    const win: TimeWindow = {
      id: `win-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: label.trim() || 'Blocked Window',
      startMinutes,
      endMinutes,
      enabled: true,
    };
    onUpdateRules((prev) => ({
      ...prev,
      blockedWindows: [...prev.blockedWindows, win],
    }));
  };

  const toggleBlockedWindow = (id: string) => {
    onUpdateRules((prev) => ({
      ...prev,
      blockedWindows: prev.blockedWindows.map((w) =>
        w.id === id ? { ...w, enabled: !w.enabled } : w,
      ),
    }));
  };

  const removeBlockedWindow = (id: string) => {
    onUpdateRules((prev) => ({
      ...prev,
      blockedWindows: prev.blockedWindows.filter((w) => w.id !== id),
    }));
  };

  const handleAddPriorityRule = () => {
    if (!prioCourse) return;
    if (prioMode === 'BUNDLE' && !prioBundleId) return;
    if (
      prioMode === 'TIME_SLOT' &&
      prioStart !== '' &&
      prioEnd !== '' &&
      prioEnd <= prioStart
    ) {
      return;
    }

    const newRule: SlotPriorityRule =
      prioMode === 'BUNDLE'
        ? {
            id: `prio-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            courseCode: prioCourse,
            mode: 'BUNDLE',
            preferredBundleId: prioBundleId,
            enabled: true,
          }
        : {
            id: `prio-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            courseCode: prioCourse,
            mode: 'TIME_SLOT',
            componentScope: prioScope,
            preferredDays: [...prioDays],
            startMinutes: prioStart === '' ? null : prioStart,
            endMinutes: prioEnd === '' ? null : prioEnd,
            enabled: true,
          };

    onUpdateRules((prev) => ({
      ...prev,
      priorityRules: [...(prev.priorityRules ?? []), newRule],
    }));
    setPrioBundleId('');
  };

  const movePriorityRule = (index: number, direction: -1 | 1) => {
    onUpdateRules((prev) => {
      const list = [...(prev.priorityRules ?? [])];
      const target = index + direction;
      if (target < 0 || target >= list.length) return prev;
      const tmp = list[index];
      list[index] = list[target];
      list[target] = tmp;
      return { ...prev, priorityRules: list };
    });
  };

  const togglePriorityRule = (id: string) => {
    onUpdateRules((prev) => ({
      ...prev,
      priorityRules: (prev.priorityRules ?? []).map((r) =>
        r.id === id ? { ...r, enabled: !r.enabled } : r,
      ),
    }));
  };

  const removePriorityRule = (id: string) => {
    onUpdateRules((prev) => ({
      ...prev,
      priorityRules: (prev.priorityRules ?? []).filter((r) => r.id !== id),
    }));
  };

  const hasEmptySolverResult =
    solverOutput !== null && solverOutput.schedules.length === 0;

  const activePriorityCount = priorityRules.filter((r) => r.enabled).length;

  const activeTimeCount =
    (rules.earliestStartMinutes !== null ? 1 : 0) +
    (rules.latestEndMinutes !== null ? 1 : 0) +
    (rules.blockedDays.length > 0 ? 1 : 0) +
    (rules.minGapMinutes > 0 ? 1 : 0);

  const activeLabSafetyCount =
    (rules.maxLabsPerDay !== null ? 1 : 0) +
    (rules.noBackToBackLabs ? 1 : 0) +
    (rules.excludeConsentRequired ? 1 : 0) +
    (rules.excludeFullSections ? 1 : 0) +
    (rules.excludeTbaTimes ? 1 : 0);

  const activeWindowCount = rules.blockedWindows.filter((w) => w.enabled).length;

  return (
    <section
      aria-label="Scheduling Rules"
      className="flex flex-col h-full rounded-2xl border border-slate-800 bg-slate-900/70 overflow-hidden"
    >
      {/* Top Sticky Panel Header */}
      <div className="border-b border-slate-800/80 px-3.5 py-3 bg-slate-900/90 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-indigo-400" />
          <h2 className="text-sm font-semibold text-slate-100">Rule Builder</h2>
          <span className="rounded-full bg-indigo-500/15 border border-indigo-500/30 px-2 py-0.5 text-[10px] font-semibold text-indigo-200">
            {countActiveRules(rules)} active
          </span>
        </div>

        {onCollapseSidebar && (
          <button
            type="button"
            onClick={onCollapseSidebar}
            aria-label="Collapse rules sidebar"
            title="Collapse rules sidebar"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <PanelRightClose className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Scrollable Accordion Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {/* Diagnostics Banner when 0 valid schedules found */}
        {hasEmptySolverResult && (
          <div
            role="region"
            aria-label="Rule relaxation diagnostics"
            className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 space-y-2.5"
          >
            <div className="flex items-start gap-2 text-xs text-amber-200">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
              <div>
                <p className="font-semibold">No schedules satisfied all active rules.</p>
                <p className="text-[11px] text-amber-200/80">
                  {solverOutput.diagnostics.length > 0
                    ? 'Try relaxing one of these conflicting constraints:'
                    : 'Courses may directly conflict on meeting times or have zero open sections.'}
                </p>
              </div>
            </div>
            {solverOutput.diagnostics.length > 0 && (
              <div className="space-y-1.5">
                {solverOutput.diagnostics.map((diag) => (
                  <div
                    key={diag.ruleKey}
                    className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/20 bg-slate-950/60 px-2.5 py-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-amber-100">
                        {diag.label}{' '}
                        <span className="text-emerald-300">
                          (+{diag.unlockedCount} schedules)
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400">{diag.description}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onApplyRelaxation(diag.ruleKey)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md bg-amber-500/20 border border-amber-400/40 px-2 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30"
                    >
                      <Wrench className="h-3 w-3" />
                      Relax
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 1. Ranked Course & Time-Slot Priorities (#1 Highest First) */}
        <AccordionGroup
          title="Priority Order"
          badge={activePriorityCount > 0 ? `${activePriorityCount} ranked` : undefined}
          isOpen={openPriorities}
          onToggle={() => setOpenPriorities((v) => !v)}
        >
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Rank your top course LEC/LAB slots in order. <strong>#1</strong> gets top
            priority, followed by <strong>#2</strong>, <strong>#3</strong>, and so on without
            blocking valid backups.
          </p>

          {/* Active Priority Queue */}
          {priorityRules.length > 0 && (
            <div aria-label="Ranked priority list" className="space-y-1.5">
              {priorityRules.map((rule, idx) => (
                <div
                  key={rule.id}
                  className={`rounded-lg border px-2.5 py-2 text-[11px] flex items-start justify-between gap-2 ${
                    rule.enabled
                      ? 'border-indigo-500/35 bg-indigo-950/25 text-slate-100'
                      : 'border-slate-800 bg-slate-950/50 text-slate-500 opacity-70'
                  }`}
                >
                  <label className="flex items-start gap-2 min-w-0 flex-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={() => togglePriorityRule(rule.id)}
                      aria-label={`Enable priority ${idx + 1} for ${rule.courseCode}`}
                      className="mt-0.5 h-3.5 w-3.5 rounded border-slate-600 bg-slate-950 text-indigo-500"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className="inline-flex items-center justify-center rounded bg-indigo-500/25 border border-indigo-400/40 px-1.5 py-0.2 text-[10px] font-bold text-indigo-200">
                          #{idx + 1}
                        </span>
                        <span className="font-bold text-slate-100">{rule.courseCode}</span>
                      </div>
                      <p className="text-[10px] text-slate-300 leading-snug break-words">
                        {formatPriorityRuleSummary(rule, coursesByCode)}
                      </p>
                    </div>
                  </label>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => movePriorityRule(idx, -1)}
                      aria-label={`Move priority ${idx + 1} up`}
                      title="Higher priority"
                      className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-30"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === priorityRules.length - 1}
                      onClick={() => movePriorityRule(idx, 1)}
                      aria-label={`Move priority ${idx + 1} down`}
                      title="Lower priority"
                      className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-30"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removePriorityRule(rule.id)}
                      aria-label={`Remove priority ${idx + 1}`}
                      className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Add New Priority Form */}
          {courses.length === 0 ? (
            <p className="text-[11px] text-slate-500 italic">
              Import courses first to rank preferred sections and time slots.
            </p>
          ) : (
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5 space-y-2.5">
              {/* Course Picker */}
              <div className="space-y-1">
                <label
                  htmlFor="priority-course-select"
                  className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400"
                >
                  Course
                </label>
                <select
                  id="priority-course-select"
                  aria-label="Priority course"
                  value={prioCourse}
                  onChange={(e) => {
                    setPrioCourse(e.target.value);
                    setPrioBundleId('');
                  }}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100"
                >
                  <option value="">Choose a course...</option>
                  {orderedPickerCourses.map((c) => (
                    <option key={c.courseCode} value={c.courseCode}>
                      {c.courseCode} — {c.title}
                    </option>
                  ))}
                </select>
              </div>

              {/* Exact Section vs Time Slot Mode Toggle */}
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-950 p-0.5 border border-slate-800">
                <button
                  type="button"
                  onClick={() => setPrioMode('BUNDLE')}
                  className={`rounded-md py-1 text-[11px] font-semibold transition-colors ${
                    prioMode === 'BUNDLE'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Specific LEC/LAB
                </button>
                <button
                  type="button"
                  onClick={() => setPrioMode('TIME_SLOT')}
                  className={`rounded-md py-1 text-[11px] font-semibold transition-colors ${
                    prioMode === 'TIME_SLOT'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Time Window
                </button>
              </div>

              {prioMode === 'BUNDLE' ? (
                <div className="space-y-1">
                  <label
                    htmlFor="priority-bundle-select"
                    className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400"
                  >
                    Preferred Section (LEC + LAB)
                  </label>
                  <select
                    id="priority-bundle-select"
                    aria-label="Preferred section bundle"
                    disabled={!activePrioCourseObj}
                    value={prioBundleId}
                    onChange={(e) => setPrioBundleId(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100 disabled:opacity-50"
                  >
                    <option value="">Select section...</option>
                    {activePrioCourseObj?.bundles.map((b) => {
                      const slotSummary = b.slots
                        .filter((s) => !s.isTba)
                        .map(
                          (s) =>
                            `${s.componentType} ${s.days.join('/')} ${formatMinutes12h(
                              s.startMinutes,
                            )}–${formatMinutes12h(s.endMinutes)}`,
                        )
                        .join(' + ');
                      return (
                        <option key={b.bundleId} value={b.bundleId}>
                          {b.displaySection}
                          {b.activity ? ` (${b.activity})` : ''}
                          {slotSummary ? ` — ${slotSummary}` : ' — TBA'}
                        </option>
                      );
                    })}
                  </select>
                </div>
              ) : (
                <div className="space-y-2">
                  {/* Component Scope */}
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        ['ALL', 'LEC & LAB'],
                        ['LEC', 'LEC Only'],
                        ['LAB', 'LAB Only'],
                      ] as const
                    ).map(([scope, label]) => (
                      <button
                        key={scope}
                        type="button"
                        onClick={() => setPrioScope(scope)}
                        className={`rounded-md border py-1 text-[10px] font-semibold ${
                          prioScope === scope
                            ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
                            : 'border-slate-700 bg-slate-950 text-slate-400'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {/* Preferred Days (optional) */}
                  <div className="space-y-1">
                    <span className="block text-[10px] text-slate-400">
                      Preferred Days (leave empty for any day)
                    </span>
                    <div className="grid grid-cols-6 gap-1">
                      {DAYS_OF_WEEK.map((day) => {
                        const active = prioDays.includes(day);
                        return (
                          <button
                            key={day}
                            type="button"
                            onClick={() =>
                              setPrioDays((prev) =>
                                prev.includes(day)
                                  ? prev.filter((d) => d !== day)
                                  : [...prev, day],
                              )
                            }
                            className={`rounded border py-0.5 text-[10px] font-semibold ${
                              active
                                ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                                : 'border-slate-700 bg-slate-950 text-slate-400'
                            }`}
                          >
                            {DAY_LABELS[day]}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Preferred Start/End Time */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      aria-label="Priority start time"
                      value={prioStart}
                      onChange={(e) =>
                        setPrioStart(e.target.value === '' ? '' : Number(e.target.value))
                      }
                      className="rounded-lg border border-slate-700 bg-slate-950 px-1.5 py-1 text-[11px] text-slate-100"
                    >
                      <option value="">Any start</option>
                      {TIME_OPTIONS.map((m) => (
                        <option key={m} value={m}>
                          {formatMinutes12h(m)}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Priority end time"
                      value={prioEnd}
                      onChange={(e) =>
                        setPrioEnd(e.target.value === '' ? '' : Number(e.target.value))
                      }
                      className="rounded-lg border border-slate-700 bg-slate-950 px-1.5 py-1 text-[11px] text-slate-100"
                    >
                      <option value="">Any end</option>
                      {TIME_OPTIONS.map((m) => (
                        <option key={m} value={m}>
                          {formatMinutes12h(m)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={!prioCourse || (prioMode === 'BUNDLE' && !prioBundleId)}
                onClick={handleAddPriorityRule}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <ListOrdered className="h-3.5 w-3.5" />
                Add as Priority #{priorityRules.length + 1}
              </button>
            </div>
          )}
        </AccordionGroup>

        {/* 2. Time Bounds & Blocked Days */}
        <AccordionGroup
          title="Time & Free Days"
          badge={activeTimeCount > 0 ? `${activeTimeCount} set` : undefined}
          isOpen={openTimeDays}
          onToggle={() => setOpenTimeDays((v) => !v)}
        >
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label
                htmlFor="rule-earliest-start"
                className="block text-[11px] font-medium text-slate-300"
              >
                Earliest Start
              </label>
              <select
                id="rule-earliest-start"
                value={rules.earliestStartMinutes ?? ''}
                onChange={(e) =>
                  onUpdateRules((prev) => ({
                    ...prev,
                    earliestStartMinutes:
                      e.target.value === '' ? null : Number(e.target.value),
                  }))
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100"
              >
                <option value="">Any</option>
                {TIME_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {formatMinutes12h(m)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label
                htmlFor="rule-latest-end"
                className="block text-[11px] font-medium text-slate-300"
              >
                Latest End
              </label>
              <select
                id="rule-latest-end"
                value={rules.latestEndMinutes ?? ''}
                onChange={(e) =>
                  onUpdateRules((prev) => ({
                    ...prev,
                    latestEndMinutes:
                      e.target.value === '' ? null : Number(e.target.value),
                  }))
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100"
              >
                <option value="">Any</option>
                {TIME_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {formatMinutes12h(m)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-slate-300">
              Blocked Days (Keep Free)
            </span>
            <div className="grid grid-cols-6 gap-1">
              {DAYS_OF_WEEK.map((day) => {
                const blocked = rules.blockedDays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={blocked}
                    aria-label={`Block ${day}`}
                    onClick={() => toggleBlockedDay(day)}
                    className={`rounded-lg border py-1 text-[11px] font-semibold transition-colors ${
                      blocked
                        ? 'border-rose-500/60 bg-rose-500/20 text-rose-200'
                        : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    {DAY_LABELS[day]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="rule-min-gap"
              className="block text-[11px] font-medium text-slate-300"
            >
              Min Gap Between Classes
            </label>
            <select
              id="rule-min-gap"
              value={rules.minGapMinutes}
              onChange={(e) =>
                onUpdateRules((prev) => ({
                  ...prev,
                  minGapMinutes: Number(e.target.value),
                }))
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100"
            >
              <option value={0}>0 min (back-to-back OK)</option>
              <option value={10}>10 min</option>
              <option value={15}>15 min</option>
              <option value={30}>30 min</option>
              <option value={60}>60 min</option>
            </select>
          </div>
        </AccordionGroup>

        {/* 3. Labs, Consent & Safety */}
        <AccordionGroup
          title="Labs, Consent & Safety"
          badge={activeLabSafetyCount > 0 ? `${activeLabSafetyCount} set` : undefined}
          isOpen={openLabsSafety}
          onToggle={() => setOpenLabsSafety((v) => !v)}
        >
          <div className="space-y-1">
            <label
              htmlFor="rule-max-labs"
              className="block text-[11px] font-medium text-slate-300"
            >
              Max Labs / Day
            </label>
            <select
              id="rule-max-labs"
              value={rules.maxLabsPerDay ?? ''}
              onChange={(e) =>
                onUpdateRules((prev) => ({
                  ...prev,
                  maxLabsPerDay: e.target.value === '' ? null : Number(e.target.value),
                }))
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100"
            >
              <option value="">Unlimited</option>
              <option value={0}>0 labs/day</option>
              <option value={1}>1 lab/day</option>
              <option value={2}>2 labs/day</option>
              <option value={3}>3 labs/day</option>
            </select>
          </div>

          <div className="space-y-2 pt-0.5">
            <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
              <span>
                Academic Labs Only{' '}
                <span className="text-[10px] text-slate-400">(ignore PE/non-acad)</span>
              </span>
              <input
                type="checkbox"
                checked={rules.academicLabsOnly}
                onChange={(e) =>
                  onUpdateRules((prev) => ({
                    ...prev,
                    academicLabsOnly: e.target.checked,
                  }))
                }
                className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-indigo-500"
              />
            </label>

            <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
              <span>No Back-to-Back Labs</span>
              <input
                type="checkbox"
                checked={rules.noBackToBackLabs}
                onChange={(e) =>
                  onUpdateRules((prev) => ({
                    ...prev,
                    noBackToBackLabs: e.target.checked,
                  }))
                }
                className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-indigo-500"
              />
            </label>

            <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
              <span>Exclude Consent Required (COI)</span>
              <input
                type="checkbox"
                checked={rules.excludeConsentRequired}
                onChange={(e) =>
                  onUpdateRules((prev) => ({
                    ...prev,
                    excludeConsentRequired: e.target.checked,
                  }))
                }
                className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-indigo-500"
              />
            </label>

            <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
              <span>Exclude Full Sections (0 seats)</span>
              <input
                type="checkbox"
                checked={rules.excludeFullSections}
                onChange={(e) =>
                  onUpdateRules((prev) => ({
                    ...prev,
                    excludeFullSections: e.target.checked,
                  }))
                }
                className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-indigo-500"
              />
            </label>

            <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
              <span>Exclude TBA Times</span>
              <input
                type="checkbox"
                checked={rules.excludeTbaTimes}
                onChange={(e) =>
                  onUpdateRules((prev) => ({
                    ...prev,
                    excludeTbaTimes: e.target.checked,
                  }))
                }
                className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-indigo-500"
              />
            </label>
          </div>
        </AccordionGroup>

        {/* 4. Blocked Time Windows */}
        <AccordionGroup
          title="Blocked Time Windows"
          badge={activeWindowCount > 0 ? `${activeWindowCount} active` : undefined}
          isOpen={openWindows}
          onToggle={() => setOpenWindows((v) => !v)}
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
              <Clock className="h-3 w-3" />
              Protect breaks across all days
            </span>
            <button
              type="button"
              onClick={() => addBlockedWindow('Lunch Break', 720, 780)}
              className="text-[11px] font-medium text-indigo-300 hover:underline"
            >
              + Lunch (12–1 PM)
            </button>
          </div>

          {rules.blockedWindows.map((win) => (
            <div
              key={win.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1.5 text-xs"
            >
              <label className="flex items-center gap-2 cursor-pointer min-w-0">
                <input
                  type="checkbox"
                  checked={win.enabled}
                  onChange={() => toggleBlockedWindow(win.id)}
                  className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-950 text-indigo-500"
                />
                <span className="truncate font-medium text-slate-200">{win.label}</span>
                <span className="text-[11px] text-slate-400 shrink-0">
                  {formatMinutes12h(win.startMinutes)}–{formatMinutes12h(win.endMinutes)}
                </span>
              </label>
              <button
                type="button"
                onClick={() => removeBlockedWindow(win.id)}
                aria-label={`Remove blocked window ${win.label}`}
                className="text-slate-500 hover:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}

          <div className="grid grid-cols-12 gap-1.5">
            <input
              type="text"
              aria-label="Blocked window label"
              value={newWindowLabel}
              onChange={(e) => setNewWindowLabel(e.target.value)}
              placeholder="Label"
              className="col-span-4 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-100"
            />
            <select
              aria-label="Blocked window start"
              value={newWindowStart}
              onChange={(e) => setNewWindowStart(Number(e.target.value))}
              className="col-span-3 rounded-lg border border-slate-700 bg-slate-950 px-1 py-1 text-[11px] text-slate-100"
            >
              {TIME_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {formatMinutes12h(m)}
                </option>
              ))}
            </select>
            <select
              aria-label="Blocked window end"
              value={newWindowEnd}
              onChange={(e) => setNewWindowEnd(Number(e.target.value))}
              className="col-span-3 rounded-lg border border-slate-700 bg-slate-950 px-1 py-1 text-[11px] text-slate-100"
            >
              {TIME_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {formatMinutes12h(m)}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label="Add blocked window"
              onClick={() => addBlockedWindow(newWindowLabel, newWindowStart, newWindowEnd)}
              className="col-span-2 flex items-center justify-center rounded-lg bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </AccordionGroup>
      </div>
    </section>
  );
}
