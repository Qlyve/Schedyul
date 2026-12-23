import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Calendar,
  CalendarPlus,
  Check,
  ClipboardList,
  Clock,
  ImageDown,
  Info,
  MapPin,
  ShieldAlert,
  User,
} from 'lucide-react';
import { DAYS_OF_WEEK } from '../types/index.ts';
import type {
  Course,
  DayOfWeek,
  EnrollableBundle,
  GeneratedSchedule,
  MeetingSlot,
  ScheduleWarning,
} from '../types/index.ts';
import {
  buildEnrollmentCodeList,
  downloadScheduleIcs,
  downloadSchedulePng,
} from '../utils/index.ts';
import {
  DAY_LABELS,
  formatDurationMinutes,
  formatMinutes12h,
} from './timeUtils.ts';

export interface TimetableGridProps {
  schedule: GeneratedSchedule | null;
  coursesByCode?: Record<string, Course>;
  activeLabel?: string;
  previewBundle?: EnrollableBundle | null;
  onSwapEquivalentBundle: (courseCode: string, newBundleId: string) => void;
}

interface PositionedBlock {
  key: string;
  bundle: EnrollableBundle;
  slot: MeetingSlot;
  day: DayOfWeek;
  startMinutes: number;
  endMinutes: number;
  colorIndex: number;
  componentFacility: string;
  isPreview?: boolean;
}

const COURSE_COLOR_STYLES = [
  'border-indigo-400/60 bg-indigo-500/20 text-indigo-100',
  'border-emerald-400/60 bg-emerald-500/20 text-emerald-100',
  'border-amber-400/60 bg-amber-500/20 text-amber-100',
  'border-sky-400/60 bg-sky-500/20 text-sky-100',
  'border-fuchsia-400/60 bg-fuchsia-500/20 text-fuchsia-100',
  'border-teal-400/60 bg-teal-500/20 text-teal-100',
  'border-rose-400/60 bg-rose-500/20 text-rose-100',
  'border-violet-400/60 bg-violet-500/20 text-violet-100',
] as const;

function warningBadgeStyle(warning: ScheduleWarning): string {
  switch (warning.code) {
    case 'CONSENT_REQUIRED':
      return 'border-amber-500/50 bg-amber-500/15 text-amber-200';
    case 'SECTION_FULL':
      return 'border-rose-500/50 bg-rose-500/15 text-rose-200';
    case 'LOW_SEATS':
      return 'border-orange-500/50 bg-orange-500/15 text-orange-200';
    case 'TBA_SCHEDULE':
      return 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200';
    case 'PREREQUISITE_REMINDER':
    default:
      return 'border-sky-500/40 bg-sky-500/15 text-sky-200';
  }
}

export function TimetableGrid({
  schedule,
  coursesByCode = {},
  activeLabel,
  previewBundle = null,
  onSwapEquivalentBundle,
}: TimetableGridProps) {
  const [copiedCodes, setCopiedCodes] = useState(false);

  const {
    gridStartMin,
    gridEndMin,
    hourTicks,
    blocksByDay,
    tbaBundles,
    equivCourses,
  } = useMemo(() => {
    const defaultStart = 420; // 7:00 AM
    const defaultEnd = 1260; // 9:00 PM

    const byDay = new Map<DayOfWeek, PositionedBlock[]>();
    for (const day of DAYS_OF_WEEK) {
      byDay.set(day, []);
    }

    let minStart = defaultStart;
    let maxEnd = defaultEnd;
    const tbaList: EnrollableBundle[] = [];
    const equivList: {
      bundle: EnrollableBundle;
      alternatives: EnrollableBundle[];
    }[] = [];

    if (schedule) {
      schedule.bundles.forEach((bundle, idx) => {
        if (bundle.hasTbaSlot) {
          tbaList.push(bundle);
        }

        const alts = schedule.equivalentAlternatives[bundle.courseCode] ?? [];
        if (alts.length > 0) {
          equivList.push({ bundle, alternatives: alts });
        }

        for (const slot of bundle.slots) {
          if (
            slot.isTba ||
            slot.startMinutes === null ||
            slot.endMinutes === null ||
            slot.endMinutes <= slot.startMinutes
          ) {
            continue;
          }

          if (slot.startMinutes < minStart) {
            minStart = Math.floor(slot.startMinutes / 60) * 60;
          }
          if (slot.endMinutes > maxEnd) {
            maxEnd = Math.ceil(slot.endMinutes / 60) * 60;
          }

          const matchingComponent = bundle.components.find(
            (c) => c.classId === slot.classId,
          );
          const facility = slot.facility || matchingComponent?.facility || 'TBA';

          for (const day of slot.days) {
            const list = byDay.get(day);
            if (list) {
              list.push({
                key: `${bundle.bundleId}-${slot.slotId}-${day}`,
                bundle,
                slot,
                day,
                startMinutes: slot.startMinutes,
                endMinutes: slot.endMinutes,
                colorIndex: idx % COURSE_COLOR_STYLES.length,
                componentFacility: facility,
              });
            }
          }
        }
      });
    }

    // Add live ghost preview blocks when hovering a section in SectionInspectorDrawer
    if (previewBundle) {
      for (const slot of previewBundle.slots) {
        if (
          slot.isTba ||
          slot.startMinutes === null ||
          slot.endMinutes === null ||
          slot.endMinutes <= slot.startMinutes
        ) {
          continue;
        }
        if (slot.startMinutes < minStart) {
          minStart = Math.floor(slot.startMinutes / 60) * 60;
        }
        if (slot.endMinutes > maxEnd) {
          maxEnd = Math.ceil(slot.endMinutes / 60) * 60;
        }
        for (const day of slot.days) {
          const list = byDay.get(day);
          if (list) {
            list.push({
              key: `preview-${previewBundle.bundleId}-${slot.slotId}-${day}`,
              bundle: previewBundle,
              slot,
              day,
              startMinutes: slot.startMinutes,
              endMinutes: slot.endMinutes,
              colorIndex: 0,
              componentFacility: slot.facility || 'TBA',
              isPreview: true,
            });
          }
        }
      }
    }

    const ticks: number[] = [];
    for (let m = minStart; m <= maxEnd; m += 60) {
      ticks.push(m);
    }

    return {
      gridStartMin: minStart,
      gridEndMin: maxEnd,
      hourTicks: ticks,
      blocksByDay: byDay,
      tbaBundles: tbaList,
      equivCourses: equivList,
    };
  }, [schedule, previewBundle]);

  const handleCopyEnrollmentCodes = async () => {
    if (!schedule) return;
    const text = buildEnrollmentCodeList(
      schedule,
      coursesByCode,
      activeLabel || 'Active Schedule',
    );
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCodes(true);
      window.setTimeout(() => setCopiedCodes(false), 2000);
    } catch {
      // Fallback: ignore if clipboard API unavailable
    }
  };

  if (!schedule && !previewBundle) {
    return (
      <section
        aria-label="Weekly Timetable Grid"
        className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-10 text-center space-y-2"
      >
        <Calendar className="mx-auto h-8 w-8 text-slate-600" />
        <h3 className="text-sm font-semibold text-slate-200">
          No Schedule Selected
        </h3>
        <p className="text-xs text-slate-400 max-w-md mx-auto">
          Pick your courses in the left panel, inspect sections if desired, and click{' '}
          <strong>Generate Schedules</strong>—or choose a saved plan from the Plan A / B / C
          deck.
        </p>
      </section>
    );
  }

  const totalSpanMinutes = Math.max(60, gridEndMin - gridStartMin);
  const gridHeightPx = (totalSpanMinutes / 60) * 60;

  return (
    <section
      aria-label="Weekly Timetable Grid"
      className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-4"
    >
      {/* Header, Metrics & Export Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Calendar className="h-4 w-4 text-indigo-400" />
          <h2 className="text-sm font-semibold text-slate-100">
            {activeLabel ? `Timetable — ${activeLabel}` : 'Weekly Timetable'}
          </h2>
          {previewBundle && (
            <span className="rounded-full bg-indigo-500/20 border border-indigo-400/40 px-2 py-0.5 text-[10px] font-semibold text-indigo-200">
              Previewing {previewBundle.courseCode} {previewBundle.displaySection}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {schedule && (
            <>
              <span className="rounded-md bg-slate-950 border border-slate-800 px-2 py-1 text-slate-300">
                Acad:{' '}
                <strong className="text-indigo-300">{schedule.metrics.academicUnits}u</strong>
              </span>
              <span className="rounded-md bg-slate-950 border border-slate-800 px-2 py-1 text-slate-300">
                Non-Acad:{' '}
                <strong className="text-teal-300">
                  {schedule.metrics.nonAcademicUnits}u
                </strong>
              </span>
              <span className="rounded-md bg-slate-950 border border-slate-800 px-2 py-1 text-slate-300">
                Free:{' '}
                <strong className="text-emerald-300">
                  {schedule.metrics.freeDays.length > 0
                    ? schedule.metrics.freeDays.join(', ')
                    : 'None'}
                </strong>
              </span>
              <span className="rounded-md bg-slate-950 border border-slate-800 px-2 py-1 text-slate-300">
                Gaps:{' '}
                <strong className="text-slate-100">
                  {formatDurationMinutes(schedule.metrics.totalGapMinutes)}
                </strong>
              </span>
              <span className="rounded-md bg-slate-950 border border-slate-800 px-2 py-1 text-slate-300">
                Score: <strong className="text-amber-300">{schedule.score}</strong>
              </span>

              {/* Export Action Strip */}
              <div className="flex items-center gap-1 border-l border-slate-800 pl-2">
                <button
                  type="button"
                  onClick={() => void handleCopyEnrollmentCodes()}
                  title="Copy enrollment section codes to clipboard"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800 transition-colors"
                >
                  {copiedCodes ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <ClipboardList className="h-3 w-3 text-indigo-400" />
                      Copy Codes
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadScheduleIcs(schedule, coursesByCode, {
                      calendarName: activeLabel
                        ? `Schedyul - ${activeLabel}`
                        : 'Schedyul Timetable',
                    })
                  }
                  title="Download .ics calendar for Google/Apple/Outlook Calendar"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800 transition-colors"
                >
                  <CalendarPlus className="h-3 w-3 text-emerald-400" />
                  .ics
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadSchedulePng(schedule, activeLabel || 'Timetable')
                  }
                  title="Download high-DPI PNG snapshot of this timetable"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800 transition-colors"
                >
                  <ImageDown className="h-3 w-3 text-amber-400" />
                  PNG
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Warnings & Prerequisite Strip */}
      {schedule && schedule.warnings.length > 0 && (
        <div
          aria-label="Schedule warnings and prerequisites"
          className="flex flex-wrap gap-1.5"
        >
          {schedule.warnings.map((w, idx) => (
            <div
              key={`${w.code}-${w.courseCode}-${idx}`}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${warningBadgeStyle(
                w,
              )}`}
            >
              {w.severity === 'warning' ? (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Info className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>{w.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* Equivalence-Class Swapper */}
      {equivCourses.length > 0 && (
        <div
          aria-label="Same-time section swapper"
          className="rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-3 space-y-2"
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-200">
            <ArrowLeftRight className="h-3.5 w-3.5 text-indigo-400" />
            <span>Same-Time Section / Activity Swapper</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {equivCourses.map(({ bundle, alternatives }) => {
              const allOptions = [bundle, ...alternatives];
              return (
                <div
                  key={bundle.courseCode}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/80 px-2.5 py-1.5 text-xs"
                >
                  <label
                    htmlFor={`equiv-swap-${bundle.courseCode}`}
                    className="font-semibold text-slate-200 shrink-0"
                  >
                    {bundle.courseCode}
                  </label>
                  <select
                    id={`equiv-swap-${bundle.courseCode}`}
                    aria-label={`Swap equivalent section for ${bundle.courseCode}`}
                    value={bundle.bundleId}
                    onChange={(e) =>
                      onSwapEquivalentBundle(bundle.courseCode, e.target.value)
                    }
                    className="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    {allOptions.map((opt) => (
                      <option key={opt.bundleId} value={opt.bundleId}>
                        {opt.displaySection}
                        {opt.activity ? ` — ${opt.activity}` : ''} (
                        {opt.availableSeats}/{opt.maxSeats} seats)
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Mon–Sat Visual Timetable Grid */}
      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950">
        <div className="min-w-[580px]">
          {/* Column Headers */}
          <div className="grid grid-cols-[58px_repeat(6,minmax(0,1fr))] border-b border-slate-800 bg-slate-900/90">
            <div className="px-2 py-2 text-[11px] font-semibold text-slate-400">
              Time
            </div>
            {DAYS_OF_WEEK.map((day) => (
              <div
                key={day}
                className="border-l border-slate-800 px-2 py-2 text-center text-xs font-semibold text-slate-200"
              >
                {DAY_LABELS[day]}
              </div>
            ))}
          </div>

          {/* Hourly Body */}
          <div
            className="relative grid grid-cols-[58px_repeat(6,minmax(0,1fr))]"
            style={{ height: `${gridHeightPx}px` }}
          >
            {/* Time Axis */}
            <div className="relative border-r border-slate-800 bg-slate-950">
              {hourTicks.slice(0, -1).map((tick) => {
                const topPct = ((tick - gridStartMin) / totalSpanMinutes) * 100;
                return (
                  <div
                    key={tick}
                    style={{ top: `${topPct}%` }}
                    className="absolute left-0 right-0 px-1.5 pt-0.5 text-[10px] font-mono text-slate-500"
                  >
                    {formatMinutes12h(tick)}
                  </div>
                );
              })}
            </div>

            {/* Day Columns */}
            {DAYS_OF_WEEK.map((day) => {
              const dayBlocks = blocksByDay.get(day) ?? [];
              return (
                <div
                  key={day}
                  aria-label={`${day} schedule column`}
                  className="relative border-l border-slate-800/80"
                >
                  {/* Hour Gridlines */}
                  {hourTicks.slice(0, -1).map((tick) => {
                    const topPct = ((tick - gridStartMin) / totalSpanMinutes) * 100;
                    return (
                      <div
                        key={tick}
                        style={{ top: `${topPct}%` }}
                        className="pointer-events-none absolute left-0 right-0 border-t border-slate-800/60"
                      />
                    );
                  })}

                  {/* Positioned Class Blocks */}
                  {dayBlocks.map((block) => {
                    const topPct =
                      ((block.startMinutes - gridStartMin) / totalSpanMinutes) * 100;
                    const heightPct =
                      ((block.endMinutes - block.startMinutes) / totalSpanMinutes) *
                      100;
                    const instructorsLabel =
                      block.bundle.instructors.length > 0
                        ? block.bundle.instructors.join(', ')
                        : 'TBA';

                    const durationMin = block.endMinutes - block.startMinutes;
                    const startText = formatMinutes12h(block.startMinutes);
                    const endText = formatMinutes12h(block.endMinutes);
                    const compactTimeRange =
                      startText.slice(-2) === endText.slice(-2)
                        ? `${startText.slice(0, -3)}–${endText}`
                        : `${startText}–${endText}`;
                    const tooltipText = [
                      `${block.bundle.courseCode} ${block.bundle.displaySection} (${block.slot.componentType})`,
                      block.bundle.activity ? `Activity: ${block.bundle.activity}` : '',
                      `${startText}–${endText}`,
                      `Room: ${block.componentFacility}`,
                      `Instructor: ${instructorsLabel}`,
                      block.bundle.requiresConsent ? 'Consent Required (COI)' : '',
                    ]
                      .filter(Boolean)
                      .join('\n');

                    return (
                      <div
                        key={block.key}
                        title={tooltipText}
                        style={{
                          top: `${topPct}%`,
                          height: `${Math.max(heightPct, 4.5)}%`,
                        }}
                        className={`absolute left-1 right-1 overflow-hidden rounded-lg border px-1.5 py-1 shadow-sm flex flex-col justify-between ${
                          block.isPreview
                            ? 'z-20 border-dashed border-2 border-indigo-300 bg-indigo-500/35 text-white ring-2 ring-indigo-400/30 pointer-events-none'
                            : `z-10 ${COURSE_COLOR_STYLES[block.colorIndex]}`
                        }`}
                      >
                        <div className="space-y-0.5 min-w-0 leading-tight">
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate text-[11px] font-bold">
                              {block.bundle.courseCode} {block.bundle.displaySection}
                            </span>
                            <span className="shrink-0 rounded bg-slate-950/50 px-1 text-[9px] font-semibold">
                              {block.isPreview ? 'PREVIEW' : block.slot.componentType}
                            </span>
                          </div>

                          {block.bundle.activity && (
                            <div className="truncate text-[10px] font-semibold opacity-95">
                              {block.bundle.activity}
                            </div>
                          )}

                          <div className="flex items-center gap-1 truncate text-[10px] opacity-85">
                            <Clock className="h-2.5 w-2.5 shrink-0" />
                            <span className="truncate">{compactTimeRange}</span>
                          </div>

                          <div className="flex items-center gap-1 truncate text-[10px] opacity-85">
                            <MapPin className="h-2.5 w-2.5 shrink-0" />
                            <span className="truncate">{block.componentFacility}</span>
                          </div>

                          {durationMin >= 90 && (
                            <div className="flex items-center gap-1 truncate text-[10px] opacity-80">
                              <User className="h-2.5 w-2.5 shrink-0" />
                              <span className="truncate">{instructorsLabel}</span>
                            </div>
                          )}
                        </div>

                        {block.bundle.requiresConsent && (
                          <div className="mt-0.5 inline-flex items-center gap-1 self-start rounded bg-amber-500/30 border border-amber-400/50 px-1 py-0.5 text-[9px] font-bold text-amber-100">
                            <ShieldAlert className="h-2.5 w-2.5 shrink-0" />
                            Consent Required
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* TBA Slots Tray */}
      {tbaBundles.length > 0 && (
        <div
          aria-label="TBA Schedule Tray"
          className="rounded-xl border border-cyan-500/30 bg-cyan-950/20 p-3 space-y-2"
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-200">
            <Clock className="h-3.5 w-3.5 text-cyan-400" />
            <span>TBA / Unscheduled Time Slots ({tbaBundles.length})</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {tbaBundles.map((bundle) => {
              const instructorsLabel =
                bundle.instructors.length > 0
                  ? bundle.instructors.join(', ')
                  : 'TBA';
              const facility =
                bundle.components.map((c) => c.facility).find(Boolean) || 'TBA';

              return (
                <div
                  key={bundle.bundleId}
                  className="rounded-lg border border-cyan-500/30 bg-slate-950/80 px-3 py-2 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-100">
                      {bundle.courseCode} ({bundle.displaySection})
                    </span>
                    <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-200">
                      TBA
                    </span>
                  </div>
                  {bundle.activity && (
                    <div className="text-[11px] font-medium text-teal-300">
                      {bundle.activity}
                    </div>
                  )}
                  <div className="text-[11px] text-slate-400">
                    Room: {facility} · Instructor: {instructorsLabel}
                  </div>
                  {bundle.requiresConsent && (
                    <div className="inline-flex items-center gap-1 rounded bg-amber-500/20 border border-amber-500/40 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                      <ShieldAlert className="h-3 w-3" />
                      Consent Required
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
