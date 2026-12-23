import { useState, type ReactNode } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  ChevronDown,
  ChevronRight,
  Clock,
  PanelRightClose,
  Plus,
  Sliders,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  DAYS_OF_WEEK,
  DEFAULT_OPTIMIZATION_WEIGHTS,
  DEFAULT_RULE_SET,
} from '../types/index.ts';
import type {
  Course,
  CourseDayAffinityRule,
  CoursePairRule,
  DayOfWeek,
  OptimizationWeights,
  RuleSet,
  RuleTemplate,
  SolverOutput,
  TimeWindow,
} from '../types/index.ts';
import { DAY_LABELS, formatMinutes12h } from './timeUtils.ts';

export interface RuleSidebarProps {
  rules: RuleSet;
  ruleTemplates: RuleTemplate[];
  courses: Course[];
  solverOutput: SolverOutput | null;
  onUpdateRules: (updater: Partial<RuleSet> | ((prev: RuleSet) => RuleSet)) => void;
  onApplyTemplate: (template: RuleTemplate) => void;
  onSaveCustomTemplate: (name: string, description?: string) => RuleTemplate;
  onDeleteTemplate: (id: string) => void;
  onApplyRelaxation: (ruleKey: string) => void;
  onCollapseSidebar?: () => void;
}

const BUILTIN_PRESETS: RuleTemplate[] = [
  {
    id: 'builtin-balanced',
    name: 'Balanced Default',
    description: 'Academic labs cap off, minimal gaps, compact days.',
    rules: {
      ...DEFAULT_RULE_SET,
      weights: { ...DEFAULT_OPTIMIZATION_WEIGHTS },
    },
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'builtin-no-sat',
    name: 'No Saturday',
    description: 'Keep Saturdays completely free.',
    rules: {
      ...DEFAULT_RULE_SET,
      blockedDays: ['SAT'],
      weights: { ...DEFAULT_OPTIMIZATION_WEIGHTS },
    },
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'builtin-no-b2b-labs',
    name: 'No Back-to-Back Labs',
    description: 'Max 1 academic lab per day and no zero-gap labs.',
    rules: {
      ...DEFAULT_RULE_SET,
      maxLabsPerDay: 1,
      academicLabsOnly: true,
      noBackToBackLabs: true,
      weights: { ...DEFAULT_OPTIMIZATION_WEIGHTS },
    },
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'builtin-compact-morning',
    name: 'Compact Morning',
    description: '8:00 AM - 4:00 PM window with morning preference.',
    rules: {
      ...DEFAULT_RULE_SET,
      earliestStartMinutes: 480,
      latestEndMinutes: 960,
      blockedDays: ['SAT'],
      weights: {
        ...DEFAULT_OPTIMIZATION_WEIGHTS,
        preferMorning: 3,
        compactDays: 3,
      },
    },
    createdAt: '',
    updatedAt: '',
  },
];

const TIME_OPTIONS: number[] = [];
for (let m = 360; m <= 1290; m += 30) {
  TIME_OPTIONS.push(m);
}

function parseInstructorList(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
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
  if (rules.maxContactHoursPerDay !== null) count += 1;
  if (rules.maxAcademicUnitsPerDay !== null) count += 1;
  if (rules.preferredInstructors.length > 0) count += 1;
  if (rules.excludedInstructors.length > 0) count += 1;
  if (rules.coursePairRules.some((r) => r.enabled)) count += 1;
  if (rules.courseDayAffinityRules.some((r) => r.enabled)) count += 1;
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

export function RuleSidebar({
  rules,
  ruleTemplates,
  courses,
  solverOutput,
  onUpdateRules,
  onApplyTemplate,
  onSaveCustomTemplate,
  onDeleteTemplate,
  onApplyRelaxation,
  onCollapseSidebar,
}: RuleSidebarProps) {
  const [templateName, setTemplateName] = useState('');

  // Collapsible accordion group state
  const [openPresets, setOpenPresets] = useState(true);
  const [openTimeDays, setOpenTimeDays] = useState(true);
  const [openLabsSafety, setOpenLabsSafety] = useState(true);
  const [openWindows, setOpenWindows] = useState(false);
  const [openAdvanced, setOpenAdvanced] = useState(false);

  // Blocked window creation form
  const [newWindowLabel, setNewWindowLabel] = useState('Lunch');
  const [newWindowStart, setNewWindowStart] = useState(720);
  const [newWindowEnd, setNewWindowEnd] = useState(780);

  // Course pair rule creation form
  const [pairCourseA, setPairCourseA] = useState('');
  const [pairCourseB, setPairCourseB] = useState('');
  const [pairMode, setPairMode] = useState<'NOT_SAME_DAY' | 'PREFER_SAME_DAY'>(
    'NOT_SAME_DAY',
  );

  // Course day affinity form
  const [affinityCourse, setAffinityCourse] = useState('');
  const [affinityDays, setAffinityDays] = useState<DayOfWeek[]>(['SAT']);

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

  const handleSaveTemplate = () => {
    if (!templateName.trim()) return;
    onSaveCustomTemplate(templateName.trim());
    setTemplateName('');
  };

  const addCoursePairRule = () => {
    const a = pairCourseA.trim();
    const b = pairCourseB.trim();
    if (!a || !b || a === b) return;
    const rule: CoursePairRule = {
      id: `pair-${Date.now()}`,
      courseA: a,
      courseB: b,
      mode: pairMode,
      enabled: true,
    };
    onUpdateRules((prev) => ({
      ...prev,
      coursePairRules: [...prev.coursePairRules, rule],
    }));
    setPairCourseA('');
    setPairCourseB('');
  };

  const toggleCoursePairRule = (id: string) => {
    onUpdateRules((prev) => ({
      ...prev,
      coursePairRules: prev.coursePairRules.map((r) =>
        r.id === id ? { ...r, enabled: !r.enabled } : r,
      ),
    }));
  };

  const removeCoursePairRule = (id: string) => {
    onUpdateRules((prev) => ({
      ...prev,
      coursePairRules: prev.coursePairRules.filter((r) => r.id !== id),
    }));
  };

  const addDayAffinityRule = () => {
    const code = affinityCourse.trim();
    if (!code || affinityDays.length === 0) return;
    const rule: CourseDayAffinityRule = {
      id: `aff-${Date.now()}`,
      courseCode: code,
      avoidDays: [...affinityDays],
      enabled: true,
    };
    onUpdateRules((prev) => ({
      ...prev,
      courseDayAffinityRules: [...prev.courseDayAffinityRules, rule],
    }));
    setAffinityCourse('');
  };

  const toggleDayAffinityRule = (id: string) => {
    onUpdateRules((prev) => ({
      ...prev,
      courseDayAffinityRules: prev.courseDayAffinityRules.map((r) =>
        r.id === id ? { ...r, enabled: !r.enabled } : r,
      ),
    }));
  };

  const removeDayAffinityRule = (id: string) => {
    onUpdateRules((prev) => ({
      ...prev,
      courseDayAffinityRules: prev.courseDayAffinityRules.filter((r) => r.id !== id),
    }));
  };

  const updateWeight = (key: keyof OptimizationWeights, value: number) => {
    onUpdateRules((prev) => ({
      ...prev,
      weights: {
        ...prev.weights,
        [key]: value,
      },
    }));
  };

  const hasEmptySolverResult =
    solverOutput !== null && solverOutput.schedules.length === 0;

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

  const activeAdvancedCount =
    (rules.maxContactHoursPerDay !== null ? 1 : 0) +
    (rules.maxAcademicUnitsPerDay !== null ? 1 : 0) +
    (rules.preferredInstructors.length > 0 ? 1 : 0) +
    (rules.excludedInstructors.length > 0 ? 1 : 0) +
    rules.coursePairRules.filter((r) => r.enabled).length +
    rules.courseDayAffinityRules.filter((r) => r.enabled).length;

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

        <div className="flex items-center gap-1.5">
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

        {/* 1. Presets & Saved Templates */}
        <AccordionGroup
          title="Presets & Templates"
          badge={ruleTemplates.length > 0 ? `${ruleTemplates.length} saved` : undefined}
          isOpen={openPresets}
          onToggle={() => setOpenPresets((v) => !v)}
        >
          <div className="flex flex-wrap gap-1.5">
            {BUILTIN_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onApplyTemplate(preset)}
                title={preset.description}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-indigo-500/60 hover:text-indigo-200"
              >
                <Sparkles className="h-3 w-3 text-indigo-400" />
                {preset.name}
              </button>
            ))}
          </div>

          {ruleTemplates.length > 0 && (
            <div className="space-y-1">
              {ruleTemplates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1 text-[11px]"
                >
                  <button
                    type="button"
                    onClick={() => onApplyTemplate(tpl)}
                    className="text-left font-medium text-indigo-300 hover:underline truncate"
                  >
                    {tpl.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteTemplate(tpl.id)}
                    aria-label={`Delete template ${tpl.name}`}
                    className="text-slate-500 hover:text-rose-400"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex gap-1.5">
            <input
              type="text"
              aria-label="New rule template name"
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              placeholder="Save current rules as..."
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleSaveTemplate}
              aria-label="Save rule template"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              Save
            </button>
          </div>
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

        {/* 5. Advanced, Senior Rules & Soft Weights */}
        <AccordionGroup
          title="Advanced & Weights"
          badge={activeAdvancedCount > 0 ? `${activeAdvancedCount} set` : undefined}
          isOpen={openAdvanced}
          onToggle={() => setOpenAdvanced((v) => !v)}
        >
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label
                htmlFor="rule-max-contact"
                className="block text-[11px] font-medium text-slate-300"
              >
                Max Contact Hrs / Day
              </label>
              <input
                id="rule-max-contact"
                type="number"
                min={1}
                max={16}
                step={0.5}
                value={rules.maxContactHoursPerDay ?? ''}
                placeholder="Any"
                onChange={(e) =>
                  onUpdateRules((prev) => ({
                    ...prev,
                    maxContactHoursPerDay:
                      e.target.value === '' ? null : Number(e.target.value),
                  }))
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="rule-max-units-day"
                className="block text-[11px] font-medium text-slate-300"
              >
                Max Acad Units / Day
              </label>
              <input
                id="rule-max-units-day"
                type="number"
                min={1}
                max={24}
                step={1}
                value={rules.maxAcademicUnitsPerDay ?? ''}
                placeholder="Any"
                onChange={(e) =>
                  onUpdateRules((prev) => ({
                    ...prev,
                    maxAcademicUnitsPerDay:
                      e.target.value === '' ? null : Number(e.target.value),
                  }))
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="space-y-1">
              <label
                htmlFor="rule-preferred-instructors"
                className="block text-[11px] font-medium text-slate-300"
              >
                Preferred Instructors (comma-separated)
              </label>
              <input
                id="rule-preferred-instructors"
                type="text"
                value={rules.preferredInstructors.join(', ')}
                onChange={(e) =>
                  onUpdateRules((prev) => ({
                    ...prev,
                    preferredInstructors: parseInstructorList(e.target.value),
                  }))
                }
                placeholder="Prof. Ada Lovelace"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-600"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="rule-excluded-instructors"
                className="block text-[11px] font-medium text-slate-300"
              >
                Excluded Instructors (comma-separated)
              </label>
              <input
                id="rule-excluded-instructors"
                type="text"
                value={rules.excludedInstructors.join(', ')}
                onChange={(e) =>
                  onUpdateRules((prev) => ({
                    ...prev,
                    excludedInstructors: parseInstructorList(e.target.value),
                  }))
                }
                placeholder="Instructor name"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-600"
              />
            </div>
          </div>

          {/* Course Pair Rules */}
          <div className="space-y-2">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Course Pair Rules
            </span>
            {rules.coursePairRules.map((pr) => (
              <div
                key={pr.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-2 py-1 text-[11px]"
              >
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pr.enabled}
                    onChange={() => toggleCoursePairRule(pr.id)}
                    className="h-3 w-3 rounded border-slate-600 bg-slate-950 text-indigo-500"
                  />
                  <span>
                    {pr.courseA} + {pr.courseB} ({pr.mode})
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => removeCoursePairRule(pr.id)}
                  aria-label={`Remove pair rule ${pr.courseA} ${pr.courseB}`}
                  className="text-slate-500 hover:text-rose-400"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
            {courses.length >= 2 && (
              <div className="grid grid-cols-12 gap-1">
                <select
                  aria-label="Pair rule course A"
                  value={pairCourseA}
                  onChange={(e) => setPairCourseA(e.target.value)}
                  className="col-span-4 rounded-lg border border-slate-700 bg-slate-950 px-1.5 py-1 text-[11px]"
                >
                  <option value="">Course A</option>
                  {courses.map((c) => (
                    <option key={c.courseCode} value={c.courseCode}>
                      {c.courseCode}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Pair rule course B"
                  value={pairCourseB}
                  onChange={(e) => setPairCourseB(e.target.value)}
                  className="col-span-4 rounded-lg border border-slate-700 bg-slate-950 px-1.5 py-1 text-[11px]"
                >
                  <option value="">Course B</option>
                  {courses.map((c) => (
                    <option key={c.courseCode} value={c.courseCode}>
                      {c.courseCode}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Pair rule mode"
                  value={pairMode}
                  onChange={(e) =>
                    setPairMode(e.target.value as 'NOT_SAME_DAY' | 'PREFER_SAME_DAY')
                  }
                  className="col-span-3 rounded-lg border border-slate-700 bg-slate-950 px-1 py-1 text-[10px]"
                >
                  <option value="NOT_SAME_DAY">Not Same Day</option>
                  <option value="PREFER_SAME_DAY">Same Day</option>
                </select>
                <button
                  type="button"
                  aria-label="Add course pair rule"
                  onClick={addCoursePairRule}
                  className="col-span-1 flex items-center justify-center rounded-lg bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>

          {/* Course Day Affinity Rules */}
          <div className="space-y-2">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Course Day Avoidance
            </span>
            {rules.courseDayAffinityRules.map((ar) => (
              <div
                key={ar.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-2 py-1 text-[11px]"
              >
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ar.enabled}
                    onChange={() => toggleDayAffinityRule(ar.id)}
                    className="h-3 w-3 rounded border-slate-600 bg-slate-950 text-indigo-500"
                  />
                  <span>
                    {ar.courseCode} avoid {ar.avoidDays.join(', ')}
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => removeDayAffinityRule(ar.id)}
                  aria-label={`Remove day avoidance for ${ar.courseCode}`}
                  className="text-slate-500 hover:text-rose-400"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
            {courses.length >= 1 && (
              <div className="space-y-1.5">
                <div className="flex gap-1.5">
                  <select
                    aria-label="Affinity course"
                    value={affinityCourse}
                    onChange={(e) => setAffinityCourse(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px]"
                  >
                    <option value="">Select course...</option>
                    {courses.map((c) => (
                      <option key={c.courseCode} value={c.courseCode}>
                        {c.courseCode}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={addDayAffinityRule}
                    className="rounded-lg bg-slate-800 border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                  >
                    Add
                  </button>
                </div>
                <div className="flex flex-wrap gap-1">
                  {DAYS_OF_WEEK.map((day) => {
                    const active = affinityDays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() =>
                          setAffinityDays((prev) =>
                            prev.includes(day)
                              ? prev.filter((d) => d !== day)
                              : [...prev, day],
                          )
                        }
                        className={`rounded border px-1.5 py-0.5 text-[10px] ${
                          active
                            ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                            : 'border-slate-700 bg-slate-950 text-slate-400'
                        }`}
                      >
                        {DAY_LABELS[day]}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Optimization Weights */}
          <div className="space-y-2">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Soft Ranking Weights (0–5)
            </span>
            {(
              [
                ['minimizeGaps', 'Minimize Gaps'],
                ['compactDays', 'Compact Days (Free Days)'],
                ['preferMorning', 'Prefer Morning'],
                ['preferAfternoon', 'Prefer Afternoon'],
                ['preferLightWeekEdges', 'Light Mon / Sat'],
                ['preferPreferredInstructors', 'Preferred Instructors'],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="space-y-0.5">
                <div className="flex justify-between text-[11px] text-slate-300">
                  <label htmlFor={`weight-${key}`}>{label}</label>
                  <span className="font-mono text-indigo-300">{rules.weights[key]}</span>
                </div>
                <input
                  id={`weight-${key}`}
                  type="range"
                  min={0}
                  max={5}
                  step={1}
                  value={rules.weights[key]}
                  onChange={(e) => updateWeight(key, Number(e.target.value))}
                  className="w-full accent-indigo-500"
                />
              </div>
            ))}
          </div>
        </AccordionGroup>
      </div>
    </section>
  );
}
