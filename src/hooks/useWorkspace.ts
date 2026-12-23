import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  loadSampleCatalog,
  normalizeCourseCode,
  parseAndMergeCatalog,
  parseRawImportPayload,
} from '../adapters/index.ts';
import {
  createWorkerSolverEngine,
  recomputeScheduleDerivedFields,
} from '../solver/index.ts';
import {
  createEmptyWorkspaceState,
  createStorageRepository,
  hydrateRuleSet,
} from '../store/index.ts';
import type {
  Course,
  EnrollableBundle,
  GeneratedSchedule,
  ImportOptions,
  ImportReport,
  ISolverEngine,
  IStorageRepository,
  RuleSet,
  RuleTemplate,
  SchedulePlan,
  SolverOutput,
  WorkspaceState,
} from '../types/index.ts';

const DEFAULT_SAMPLE_COURSE_CODES = ['CS 101', 'PHYS 10', 'LANG 10', 'PE 12'] as const;

export type PlanSlotName = 'Plan A' | 'Plan B' | 'Plan C';

export function relaxRuleByKey(rules: RuleSet, ruleKey: string): RuleSet {
  switch (ruleKey) {
    case 'earliestStartMinutes':
      return { ...rules, earliestStartMinutes: null };
    case 'latestEndMinutes':
      return { ...rules, latestEndMinutes: null };
    case 'maxLabsPerDay':
      return { ...rules, maxLabsPerDay: null };
    case 'noBackToBackLabs':
      return { ...rules, noBackToBackLabs: false };
    case 'blockedDays':
      return { ...rules, blockedDays: [] };
    case 'blockedWindows':
      return {
        ...rules,
        blockedWindows: rules.blockedWindows.map((w) => ({ ...w, enabled: false })),
      };
    case 'minGapMinutes':
      return { ...rules, minGapMinutes: 0 };
    case 'excludeConsentRequired':
      return { ...rules, excludeConsentRequired: false };
    case 'excludeFullSections':
      return { ...rules, excludeFullSections: false };
    case 'excludeTbaTimes':
      return { ...rules, excludeTbaTimes: false };
    case 'excludedInstructors':
      return { ...rules, excludedInstructors: [] };
    case 'maxContactHoursPerDay':
      return { ...rules, maxContactHoursPerDay: null };
    case 'maxAcademicUnitsPerDay':
      return { ...rules, maxAcademicUnitsPerDay: null };
    case 'allowedActivities':
      return { ...rules, allowedActivities: {} };
    case 'lockedBundles':
      return { ...rules, lockedBundles: {} };
    case 'excludedBundleIds':
      return { ...rules, excludedBundleIds: [] };
    case 'coursePairRules':
      return {
        ...rules,
        coursePairRules: rules.coursePairRules.map((p) =>
          p.mode === 'NOT_SAME_DAY' ? { ...p, enabled: false } : p,
        ),
      };
    case 'courseDayAffinityRules':
      return {
        ...rules,
        courseDayAffinityRules: rules.courseDayAffinityRules.map((a) => ({
          ...a,
          enabled: false,
        })),
      };
    default:
      return rules;
  }
}

function getCourseSafe(
  courses: Record<string, Course>,
  code: string,
): Course | undefined {
  const norm = normalizeCourseCode(code);
  if (Object.hasOwn(courses, norm)) {
    return courses[norm];
  }
  if (Object.hasOwn(courses, code)) {
    return courses[code];
  }
  return undefined;
}

function resolveCoursesForSchedule(
  catalogCourses: Record<string, Course>,
  schedule: GeneratedSchedule,
  fallbackSelectedCodes: readonly string[] = [],
): Course[] {
  const byNormCode = new Map<string, Course>();
  for (const bundle of schedule.bundles) {
    const course = getCourseSafe(catalogCourses, bundle.courseCode);
    if (course) {
      byNormCode.set(normalizeCourseCode(course.courseCode), course);
    }
  }
  if (byNormCode.size === 0) {
    for (const code of fallbackSelectedCodes) {
      const course = getCourseSafe(catalogCourses, code);
      if (course) {
        byNormCode.set(normalizeCourseCode(course.courseCode), course);
      }
    }
  }
  return Array.from(byNormCode.values());
}

export interface UseWorkspaceOptions {
  repository?: IStorageRepository;
  solverEngine?: ISolverEngine;
}

export function useWorkspace(options?: UseWorkspaceOptions) {
  const repoRef = useRef<IStorageRepository | null>(null);
  if (!repoRef.current) {
    repoRef.current = options?.repository ?? createStorageRepository();
  }

  const solverOptionRef = useRef<ISolverEngine | undefined>(options?.solverEngine);
  solverOptionRef.current = options?.solverEngine;

  const solverRef = useRef<ISolverEngine | null>(options?.solverEngine ?? null);
  const ownedSolverRef = useRef<ISolverEngine | null>(null);
  if (options?.solverEngine) {
    solverRef.current = options.solverEngine;
  }

  const solveRequestIdRef = useRef(0);
  const panicRequestIdRef = useRef(0);
  const workspaceMutationVersionRef = useRef(0);

  const [workspace, setWorkspace] = useState<WorkspaceState>(() =>
    createEmptyWorkspaceState(),
  );
  const workspaceRef = useRef<WorkspaceState>(workspace);
  workspaceRef.current = workspace;

  const [isWorkspaceLoaded, setIsWorkspaceLoaded] = useState(false);
  const [solverOutput, setSolverOutput] = useState<SolverOutput | null>(null);
  const [isSolving, setIsSolving] = useState(false);
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);
  const [lastImportReport, setLastImportReport] = useState<ImportReport | null>(null);
  const [panicSwapOutput, setPanicSwapOutput] = useState<SolverOutput | null>(null);
  const [isPanicSolving, setIsPanicSolving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const ensureSolver = useCallback((): ISolverEngine => {
    if (solverOptionRef.current) {
      solverRef.current = solverOptionRef.current;
      return solverOptionRef.current;
    }
    if (solverRef.current) {
      return solverRef.current;
    }
    const created = createWorkerSolverEngine();
    ownedSolverRef.current = created;
    solverRef.current = created;
    return created;
  }, []);

  // Load workspace from IndexedDB / storage repository on mount
  useEffect(() => {
    let cancelled = false;
    const repo = repoRef.current!;
    const initialMutationVersion = workspaceMutationVersionRef.current;

    repo
      .loadWorkspace()
      .then((loaded) => {
        if (cancelled) return;
        if (loaded && workspaceMutationVersionRef.current === initialMutationVersion) {
          workspaceRef.current = loaded;
          setWorkspace(loaded);
        }
        setIsWorkspaceLoaded(true);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMessage(
          err instanceof Error ? err.message : 'Failed to load workspace storage.',
        );
        setIsWorkspaceLoaded(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Manage owned solver worker lifecycle (StrictMode-safe; never disposes caller-injected engine)
  useEffect(() => {
    const injected = options?.solverEngine;
    if (injected) {
      solverRef.current = injected;
      return () => {
        if (ownedSolverRef.current) {
          ownedSolverRef.current.dispose?.();
          ownedSolverRef.current = null;
        }
        solverRef.current = null;
      };
    }

    const ownedEngine = ownedSolverRef.current ?? createWorkerSolverEngine();
    ownedSolverRef.current = ownedEngine;
    solverRef.current = ownedEngine;

    return () => {
      ownedEngine.dispose?.();
      if (ownedSolverRef.current === ownedEngine) {
        ownedSolverRef.current = null;
      }
      if (solverRef.current === ownedEngine) {
        solverRef.current = null;
      }
    };
  }, [options?.solverEngine]);

  const commitWorkspace = useCallback(
    (updater: (prev: WorkspaceState) => WorkspaceState): WorkspaceState => {
      workspaceMutationVersionRef.current += 1;
      const next = updater(workspaceRef.current);
      workspaceRef.current = next;
      setWorkspace(next);
      void repoRef.current?.saveWorkspace(next).catch((err) => {
        setErrorMessage(
          err instanceof Error ? err.message : 'Failed to persist workspace changes.',
        );
      });
      return next;
    },
    [],
  );

  const catalogCoursesList = useMemo<Course[]>(() => {
    return Object.values(workspace.catalog.courses).sort((a, b) =>
      a.courseCode.localeCompare(b.courseCode),
    );
  }, [workspace.catalog.courses]);

  const selectedCourses = useMemo<Course[]>(() => {
    const list: Course[] = [];
    for (const code of workspace.selectedCourseCodes) {
      const found = getCourseSafe(workspace.catalog.courses, code);
      if (found) {
        list.push(found);
      }
    }
    return list;
  }, [workspace.catalog.courses, workspace.selectedCourseCodes]);

  const planA = useMemo<SchedulePlan | null>(
    () => workspace.savedPlans.find((p) => p.name === 'Plan A') ?? null,
    [workspace.savedPlans],
  );

  const activePlan = useMemo<SchedulePlan | null>(() => {
    if (!workspace.activePlanId) return null;
    return workspace.savedPlans.find((p) => p.id === workspace.activePlanId) ?? null;
  }, [workspace.activePlanId, workspace.savedPlans]);

  const selectedCandidate = useMemo<GeneratedSchedule | null>(() => {
    if (!solverOutput || solverOutput.schedules.length === 0) return null;
    if (selectedCandidateId) {
      const found = solverOutput.schedules.find((s) => s.id === selectedCandidateId);
      if (found) return found;
    }
    return solverOutput.schedules[0];
  }, [selectedCandidateId, solverOutput]);

  const activeSchedule = useMemo<GeneratedSchedule | null>(() => {
    if (activePlan) return activePlan.schedule;
    return selectedCandidate;
  }, [activePlan, selectedCandidate]);

  const clearError = useCallback(() => {
    setErrorMessage(null);
  }, []);

  const importRawJson = useCallback(
    (jsonTexts: string[], importOptions: ImportOptions = {}): ImportReport => {
      try {
        const nonEmpty = jsonTexts.map((t) => t.trim()).filter((t) => t.length > 0);
        if (nonEmpty.length === 0) {
          throw new Error('Paste or upload at least one JSON payload to import.');
        }

        const payloads = nonEmpty.map((text) => parseRawImportPayload(text));
        const result = parseAndMergeCatalog(
          payloads,
          importOptions,
          workspaceRef.current.catalog,
        );

        commitWorkspace((prev) => {
          const validSelected = prev.selectedCourseCodes.filter((code) =>
            Boolean(getCourseSafe(result.catalog.courses, code)),
          );
          return {
            ...prev,
            catalog: result.catalog,
            selectedCourseCodes: validSelected,
          };
        });

        setLastImportReport(result.report);
        setErrorMessage(null);
        return result.report;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to import JSON.';
        setErrorMessage(message);
        throw err;
      }
    },
    [commitWorkspace],
  );

  const loadSampleCatalogData = useCallback((): ImportReport => {
    const result = loadSampleCatalog();

    commitWorkspace((prev) => {
      const existingSelected = prev.selectedCourseCodes.filter((code) =>
        Boolean(getCourseSafe(result.catalog.courses, code)),
      );

      const nextSelected =
        existingSelected.length > 0
          ? existingSelected
          : DEFAULT_SAMPLE_COURSE_CODES.filter((code) =>
              Boolean(getCourseSafe(result.catalog.courses, code)),
            );

      return {
        ...prev,
        catalog: result.catalog,
        selectedCourseCodes: nextSelected,
      };
    });

    setLastImportReport(result.report);
    setErrorMessage(null);
    return result.report;
  }, [commitWorkspace]);

  const clearCatalog = useCallback(() => {
    solveRequestIdRef.current += 1;
    panicRequestIdRef.current += 1;
    setIsSolving(false);
    setIsPanicSolving(false);
    commitWorkspace((prev) => ({
      ...prev,
      catalog: {
        schemaVersion: 1,
        termId: null,
        updatedAt: new Date().toISOString(),
        courses: {},
        watchlist: [],
      },
      selectedCourseCodes: [],
      activeRules: {
        ...prev.activeRules,
        lockedBundles: {},
        allowedActivities: {},
        excludedBundleIds: [],
      },
    }));
    setSolverOutput(null);
    setSelectedCandidateId(null);
    setPanicSwapOutput(null);
    setLastImportReport(null);
  }, [commitWorkspace]);

  const toggleCourseSelection = useCallback(
    (code: string) => {
      const norm = normalizeCourseCode(code);
      commitWorkspace((prev) => {
        const exists = prev.selectedCourseCodes.includes(norm);
        const selectedCourseCodes = exists
          ? prev.selectedCourseCodes.filter((c) => c !== norm)
          : [...prev.selectedCourseCodes, norm];
        return {
          ...prev,
          selectedCourseCodes,
        };
      });
    },
    [commitWorkspace],
  );

  const setAllowedActivities = useCallback(
    (code: string, activities: string[]) => {
      const norm = normalizeCourseCode(code);
      commitWorkspace((prev) => {
        const nextAllowed = { ...prev.activeRules.allowedActivities };
        if (activities.length === 0) {
          delete nextAllowed[norm];
        } else {
          nextAllowed[norm] = [...activities];
        }
        return {
          ...prev,
          activeRules: {
            ...prev.activeRules,
            allowedActivities: nextAllowed,
          },
        };
      });
    },
    [commitWorkspace],
  );

  const lockBundle = useCallback(
    (code: string, bundleId: string | null) => {
      const norm = normalizeCourseCode(code);
      commitWorkspace((prev) => {
        const nextLocked = { ...prev.activeRules.lockedBundles };
        if (!bundleId) {
          delete nextLocked[norm];
        } else {
          nextLocked[norm] = bundleId;
        }
        return {
          ...prev,
          activeRules: {
            ...prev.activeRules,
            lockedBundles: nextLocked,
          },
        };
      });
    },
    [commitWorkspace],
  );

  const toggleExcludeBundle = useCallback(
    (bundleId: string) => {
      commitWorkspace((prev) => {
        const exists = prev.activeRules.excludedBundleIds.includes(bundleId);
        const excludedBundleIds = exists
          ? prev.activeRules.excludedBundleIds.filter((id) => id !== bundleId)
          : [...prev.activeRules.excludedBundleIds, bundleId];
        return {
          ...prev,
          activeRules: {
            ...prev.activeRules,
            excludedBundleIds,
          },
        };
      });
    },
    [commitWorkspace],
  );

  const updateRules = useCallback(
    (updater: Partial<RuleSet> | ((prev: RuleSet) => RuleSet)) => {
      commitWorkspace((prev) => {
        const nextRules =
          typeof updater === 'function'
            ? updater(prev.activeRules)
            : {
                ...prev.activeRules,
                ...updater,
                weights: updater.weights
                  ? { ...prev.activeRules.weights, ...updater.weights }
                  : prev.activeRules.weights,
              };
        return {
          ...prev,
          activeRules: hydrateRuleSet(nextRules),
        };
      });
    },
    [commitWorkspace],
  );

  const applyRuleTemplate = useCallback(
    (template: RuleTemplate) => {
      commitWorkspace((prev) => ({
        ...prev,
        activeRules: hydrateRuleSet({
          ...template.rules,
          // Keep per-course pins/activities/exclusions intact unless template explicitly sets them
          lockedBundles:
            Object.keys(template.rules.lockedBundles).length > 0
              ? template.rules.lockedBundles
              : prev.activeRules.lockedBundles,
          allowedActivities:
            Object.keys(template.rules.allowedActivities).length > 0
              ? template.rules.allowedActivities
              : prev.activeRules.allowedActivities,
          excludedBundleIds:
            template.rules.excludedBundleIds.length > 0
              ? template.rules.excludedBundleIds
              : prev.activeRules.excludedBundleIds,
          coursePairRules:
            template.rules.coursePairRules.length > 0
              ? template.rules.coursePairRules
              : prev.activeRules.coursePairRules,
          courseDayAffinityRules:
            template.rules.courseDayAffinityRules.length > 0
              ? template.rules.courseDayAffinityRules
              : prev.activeRules.courseDayAffinityRules,
        }),
      }));
    },
    [commitWorkspace],
  );

  const saveCustomRuleTemplate = useCallback(
    (name: string, description = ''): RuleTemplate => {
      const now = new Date().toISOString();
      const template: RuleTemplate = {
        id: `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: name.trim() || 'Custom Preset',
        description: description.trim(),
        rules: hydrateRuleSet(workspaceRef.current.activeRules),
        createdAt: now,
        updatedAt: now,
      };
      commitWorkspace((prev) => ({
        ...prev,
        ruleTemplates: [...prev.ruleTemplates, template],
      }));
      return template;
    },
    [commitWorkspace],
  );

  const deleteRuleTemplate = useCallback(
    (id: string) => {
      commitWorkspace((prev) => ({
        ...prev,
        ruleTemplates: prev.ruleTemplates.filter((t) => t.id !== id),
      }));
    },
    [commitWorkspace],
  );

  const solveSchedules = useCallback(
    async (rulesOverride?: RuleSet): Promise<SolverOutput> => {
      const current = workspaceRef.current;
      const courses = current.selectedCourseCodes
        .map((c) => getCourseSafe(current.catalog.courses, c))
        .filter((c): c is Course => Boolean(c));

      const referenceBundles = current.savedPlans.find(
        (p) => p.name === 'Plan A',
      )?.schedule.bundles;

      const rules = rulesOverride ?? current.activeRules;
      const requestId = ++solveRequestIdRef.current;
      setIsSolving(true);
      setErrorMessage(null);

      try {
        const output = await ensureSolver().solve({
          courses,
          rules,
          maxResults: 50,
          referenceBundles,
          computeDiagnosticsOnEmpty: true,
        });

        if (requestId !== solveRequestIdRef.current) {
          return output;
        }

        setSolverOutput(output);
        setSelectedCandidateId(output.schedules[0]?.id ?? null);
        // Switch focus to generated candidate preview if any found, or keep activePlan null if user is browsing
        commitWorkspace((prev) => ({
          ...prev,
          activePlanId: null,
        }));
        return output;
      } catch (err) {
        if (requestId === solveRequestIdRef.current) {
          const msg = err instanceof Error ? err.message : 'Schedule generation failed.';
          setErrorMessage(msg);
        }
        throw err;
      } finally {
        if (requestId === solveRequestIdRef.current) {
          setIsSolving(false);
        }
      }
    },
    [commitWorkspace, ensureSolver],
  );

  const applyDiagnosticRelaxation = useCallback(
    async (ruleKey: string): Promise<SolverOutput> => {
      const relaxed = relaxRuleByKey(workspaceRef.current.activeRules, ruleKey);
      commitWorkspace((prev) => ({
        ...prev,
        activeRules: relaxed,
      }));
      return solveSchedules(relaxed);
    },
    [commitWorkspace, solveSchedules],
  );

  const selectCandidateSchedule = useCallback(
    (scheduleId: string) => {
      setSelectedCandidateId(scheduleId);
      commitWorkspace((prev) => ({
        ...prev,
        activePlanId: null,
      }));
    },
    [commitWorkspace],
  );

  const savePlanSlot = useCallback(
    (slotName: PlanSlotName, schedule: GeneratedSchedule, notes = ''): SchedulePlan => {
      const now = new Date().toISOString();
      let savedResult!: SchedulePlan;

      commitWorkspace((prev) => {
        const currentCourses = resolveCoursesForSchedule(
          prev.catalog.courses,
          schedule,
          prev.selectedCourseCodes,
        );

        const existingIndex = prev.savedPlans.findIndex((p) => p.name === slotName);
        const existingPlanA = prev.savedPlans.find((p) => p.name === 'Plan A');
        const referenceBundles =
          slotName === 'Plan A' ? schedule.bundles : existingPlanA?.schedule.bundles;

        const computedSchedule = recomputeScheduleDerivedFields(
          structuredClone(schedule),
          currentCourses,
          prev.activeRules,
          referenceBundles,
        );

        const planId =
          existingIndex >= 0
            ? prev.savedPlans[existingIndex].id
            : `plan-${slotName.toLowerCase().replace(/\s+/g, '-')}`;

        const nextPlan: SchedulePlan = {
          id: planId,
          name: slotName,
          notes: notes || (existingIndex >= 0 ? prev.savedPlans[existingIndex].notes : ''),
          schedule: computedSchedule,
          createdAt:
            existingIndex >= 0 ? prev.savedPlans[existingIndex].createdAt : now,
          updatedAt: now,
        };
        savedResult = nextPlan;

        let nextPlans = [...prev.savedPlans];
        if (existingIndex >= 0) {
          nextPlans[existingIndex] = nextPlan;
        } else {
          nextPlans.push(nextPlan);
        }

        // If Plan A was updated, recompute similarity diffs for Plan B / Plan C
        if (slotName === 'Plan A') {
          nextPlans = nextPlans.map((p) => {
            if (p.name === 'Plan A') return p;
            const planCourses = resolveCoursesForSchedule(
              prev.catalog.courses,
              p.schedule,
              prev.selectedCourseCodes,
            );
            return {
              ...p,
              schedule: recomputeScheduleDerivedFields(
                p.schedule,
                planCourses,
                prev.activeRules,
                nextPlan.schedule.bundles,
              ),
            };
          });
        }

        // Keep Plan A, Plan B, Plan C in canonical order
        const slotOrder: Record<string, number> = {
          'Plan A': 0,
          'Plan B': 1,
          'Plan C': 2,
        };
        nextPlans.sort(
          (a, b) => (slotOrder[a.name] ?? 99) - (slotOrder[b.name] ?? 99),
        );

        return {
          ...prev,
          savedPlans: nextPlans,
          activePlanId: nextPlan.id,
        };
      });

      return savedResult;
    },
    [commitWorkspace],
  );

  const setActivePlan = useCallback(
    (planId: string | null) => {
      commitWorkspace((prev) => ({
        ...prev,
        activePlanId: planId,
      }));
    },
    [commitWorkspace],
  );

  const deletePlan = useCallback(
    (planId: string) => {
      commitWorkspace((prev) => {
        const nextPlans = prev.savedPlans.filter((p) => p.id !== planId);
        const nextActiveId =
          prev.activePlanId === planId ? nextPlans[0]?.id ?? null : prev.activePlanId;
        return {
          ...prev,
          savedPlans: nextPlans,
          activePlanId: nextActiveId,
        };
      });
    },
    [commitWorkspace],
  );

  const swapEquivalentBundle = useCallback(
    (courseCode: string, newBundleId: string) => {
      const current = workspaceRef.current;
      const normCode = normalizeCourseCode(courseCode);

      const swapOnSchedule = (
        sched: GeneratedSchedule,
        catalogCourses: Record<string, Course>,
        selectedCourseCodes: readonly string[],
        rules: RuleSet,
        refBundles?: EnrollableBundle[],
      ): GeneratedSchedule => {
        const currentBundleIdx = sched.bundles.findIndex(
          (b) => normalizeCourseCode(b.courseCode) === normCode,
        );
        if (currentBundleIdx < 0) return sched;

        const currentBundle = sched.bundles[currentBundleIdx];
        const altsKey =
          Object.keys(sched.equivalentAlternatives).find(
            (k) => normalizeCourseCode(k) === normCode,
          ) ?? currentBundle.courseCode;
        const alts = sched.equivalentAlternatives[altsKey] ?? [];
        const targetBundle = alts.find((b) => b.bundleId === newBundleId);
        if (!targetBundle) return sched;

        const nextBundles = [...sched.bundles];
        nextBundles[currentBundleIdx] = targetBundle;

        const nextAltsForCourse = [
          ...alts.filter((b) => b.bundleId !== newBundleId),
          currentBundle,
        ].sort((a, b) => a.displaySection.localeCompare(b.displaySection));

        const nextSchedule: GeneratedSchedule = {
          ...sched,
          bundles: nextBundles,
          equivalentAlternatives: {
            ...sched.equivalentAlternatives,
            [altsKey]: nextAltsForCourse,
          },
        };

        const targetCourses = resolveCoursesForSchedule(
          catalogCourses,
          nextSchedule,
          selectedCourseCodes,
        );

        return recomputeScheduleDerivedFields(
          nextSchedule,
          targetCourses,
          rules,
          refBundles,
        );
      };

      if (current.activePlanId) {
        commitWorkspace((prev) => {
          const targetPlan = prev.savedPlans.find((p) => p.id === prev.activePlanId);
          if (!targetPlan) return prev;
          const isPlanA = targetPlan.name === 'Plan A';
          const existingRef = prev.savedPlans.find((p) => p.name === 'Plan A')?.schedule
            .bundles;
          const updatedSched = swapOnSchedule(
            targetPlan.schedule,
            prev.catalog.courses,
            prev.selectedCourseCodes,
            prev.activeRules,
            isPlanA ? undefined : existingRef,
          );
          const nextRef = isPlanA ? updatedSched.bundles : existingRef;

          const nextPlans = prev.savedPlans.map((p) => {
            if (p.id === targetPlan.id) {
              const targetCourses = resolveCoursesForSchedule(
                prev.catalog.courses,
                updatedSched,
                prev.selectedCourseCodes,
              );
              return {
                ...p,
                schedule: isPlanA
                  ? recomputeScheduleDerivedFields(
                      updatedSched,
                      targetCourses,
                      prev.activeRules,
                      updatedSched.bundles,
                    )
                  : updatedSched,
                updatedAt: new Date().toISOString(),
              };
            }
            if (isPlanA) {
              const planCourses = resolveCoursesForSchedule(
                prev.catalog.courses,
                p.schedule,
                prev.selectedCourseCodes,
              );
              return {
                ...p,
                schedule: recomputeScheduleDerivedFields(
                  p.schedule,
                  planCourses,
                  prev.activeRules,
                  nextRef,
                ),
              };
            }
            return p;
          });

          return {
            ...prev,
            savedPlans: nextPlans,
          };
        });
        return;
      }

      if (solverOutput) {
        const targetId = selectedCandidate?.id ?? solverOutput.schedules[0]?.id;
        if (!targetId) return;
        const refBundles = current.savedPlans.find((p) => p.name === 'Plan A')?.schedule
          .bundles;
        setSolverOutput((prevOut) => {
          if (!prevOut) return prevOut;
          return {
            ...prevOut,
            schedules: prevOut.schedules.map((s) =>
              s.id === targetId
                ? swapOnSchedule(
                    s,
                    current.catalog.courses,
                    current.selectedCourseCodes,
                    current.activeRules,
                    refBundles,
                  )
                : s,
            ),
          };
        });
      }
    },
    [commitWorkspace, selectedCandidate, solverOutput],
  );

  const findPanicSwaps = useCallback(
    async (failedBundleIds: string[]): Promise<SolverOutput> => {
      const current = workspaceRef.current;
      const courses = current.selectedCourseCodes
        .map((c) => getCourseSafe(current.catalog.courses, c))
        .filter((c): c is Course => Boolean(c));

      const activePlanObj = current.savedPlans.find(
        (p) => p.id === current.activePlanId,
      );
      const planAObj = current.savedPlans.find((p) => p.name === 'Plan A');
      const referenceBundles =
        planAObj?.schedule.bundles ??
        activePlanObj?.schedule.bundles ??
        activeSchedule?.bundles;

      const requestId = ++panicRequestIdRef.current;
      setIsPanicSolving(true);
      setErrorMessage(null);
      try {
        const output = await ensureSolver().findClosestReplacements(
          {
            courses,
            rules: current.activeRules,
            maxResults: 20,
            referenceBundles,
            computeDiagnosticsOnEmpty: true,
          },
          failedBundleIds,
        );
        if (requestId !== panicRequestIdRef.current) {
          return output;
        }
        setPanicSwapOutput(output);
        return output;
      } catch (err) {
        if (requestId === panicRequestIdRef.current) {
          const msg =
            err instanceof Error ? err.message : 'Failed to find panic-swap replacements.';
          setErrorMessage(msg);
        }
        throw err;
      } finally {
        if (requestId === panicRequestIdRef.current) {
          setIsPanicSolving(false);
        }
      }
    },
    [activeSchedule, ensureSolver],
  );

  const clearPanicSwaps = useCallback(() => {
    panicRequestIdRef.current += 1;
    setIsPanicSolving(false);
    setPanicSwapOutput(null);
  }, []);

  const applyPanicReplacement = useCallback(
    (replacementSchedule: GeneratedSchedule, failedBundleIds: string[]) => {
      const failedSet = new Set(failedBundleIds);
      panicRequestIdRef.current += 1;
      setIsPanicSolving(false);

      commitWorkspace((prev) => {
        const mergedExcluded = Array.from(
          new Set([...prev.activeRules.excludedBundleIds, ...failedBundleIds]),
        );
        const nextLocked: Record<string, string> = {};
        for (const [code, bId] of Object.entries(prev.activeRules.lockedBundles)) {
          if (!failedSet.has(bId)) {
            nextLocked[code] = bId;
          }
        }

        const nextRules: RuleSet = {
          ...prev.activeRules,
          excludedBundleIds: mergedExcluded,
          lockedBundles: nextLocked,
        };

        const currentCourses = resolveCoursesForSchedule(
          prev.catalog.courses,
          replacementSchedule,
          prev.selectedCourseCodes,
        );

        const activePlanObj = prev.savedPlans.find((p) => p.id === prev.activePlanId);
        const planAObj = prev.savedPlans.find((p) => p.name === 'Plan A');
        const isUpdatingPlanA = activePlanObj?.name === 'Plan A';
        const refBundles = isUpdatingPlanA
          ? replacementSchedule.bundles
          : planAObj?.schedule.bundles;

        const recomputed = recomputeScheduleDerivedFields(
          structuredClone(replacementSchedule),
          currentCourses,
          nextRules,
          refBundles,
        );

        let nextPlans = prev.savedPlans;
        if (activePlanObj) {
          const now = new Date().toISOString();
          nextPlans = prev.savedPlans.map((p) => {
            if (p.id === activePlanObj.id) {
              return {
                ...p,
                schedule: recomputed,
                updatedAt: now,
              };
            }
            if (isUpdatingPlanA) {
              const planCourses = resolveCoursesForSchedule(
                prev.catalog.courses,
                p.schedule,
                prev.selectedCourseCodes,
              );
              return {
                ...p,
                schedule: recomputeScheduleDerivedFields(
                  p.schedule,
                  planCourses,
                  nextRules,
                  recomputed.bundles,
                ),
              };
            }
            return p;
          });
        }

        return {
          ...prev,
          activeRules: nextRules,
          savedPlans: nextPlans,
        };
      });

      if (!workspaceRef.current.activePlanId) {
        setSolverOutput((prevOut) => {
          if (!prevOut) {
            return {
              schedules: [replacementSchedule],
              totalValidFound: 1,
              truncated: false,
              elapsedMs: 0,
              engine: 'typescript',
              diagnostics: [],
            };
          }
          const exists = prevOut.schedules.some((s) => s.id === replacementSchedule.id);
          return {
            ...prevOut,
            schedules: exists
              ? prevOut.schedules
              : [replacementSchedule, ...prevOut.schedules],
          };
        });
        setSelectedCandidateId(replacementSchedule.id);
      }

      setPanicSwapOutput(null);
    },
    [commitWorkspace],
  );

  const exportBackupJson = useCallback((): string => {
    const backup = repoRef.current!.exportBackup(workspaceRef.current);
    return JSON.stringify(backup, null, 2);
  }, []);

  const importBackupJson = useCallback(
    (jsonText: string) => {
      try {
        const parsed = repoRef.current!.parseBackup(jsonText);
        solveRequestIdRef.current += 1;
        panicRequestIdRef.current += 1;
        setIsSolving(false);
        setIsPanicSolving(false);
        commitWorkspace(() => parsed.state);
        setSolverOutput(null);
        setSelectedCandidateId(null);
        setPanicSwapOutput(null);
        setErrorMessage(null);
        return parsed;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Invalid backup file.';
        setErrorMessage(msg);
        throw err;
      }
    },
    [commitWorkspace],
  );

  return {
    workspace,
    isWorkspaceLoaded,
    catalogCoursesList,
    selectedCourses,
    planA,
    activePlan,
    selectedCandidate,
    activeSchedule,
    solverOutput,
    isSolving,
    lastImportReport,
    panicSwapOutput,
    isPanicSolving,
    errorMessage,
    clearError,
    importRawJson,
    loadSampleCatalogData,
    clearCatalog,
    toggleCourseSelection,
    setAllowedActivities,
    lockBundle,
    toggleExcludeBundle,
    updateRules,
    applyRuleTemplate,
    saveCustomRuleTemplate,
    deleteRuleTemplate,
    applyDiagnosticRelaxation,
    solveSchedules,
    selectCandidateSchedule,
    savePlanSlot,
    setActivePlan,
    deletePlan,
    swapEquivalentBundle,
    findPanicSwaps,
    clearPanicSwaps,
    applyPanicReplacement,
    exportBackupJson,
    importBackupJson,
  };
}

export type WorkspaceController = ReturnType<typeof useWorkspace>;
