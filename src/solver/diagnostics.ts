import type {
  RuleRelaxationSuggestion,
  RuleSet,
  SolverInput,
  SolverOutput,
} from '../types/index.ts';

interface RelaxationCandidate {
  ruleKey: string;
  label: string;
  description: string;
  isActive: (rules: RuleSet) => boolean;
  relax: (rules: RuleSet) => RuleSet;
}

const RELAXATION_CANDIDATES: readonly RelaxationCandidate[] = [
  {
    ruleKey: 'earliestStartMinutes',
    label: 'Remove earliest start time',
    description: 'Allow classes earlier than your current earliest start cutoff.',
    isActive: (r) => r.earliestStartMinutes !== null,
    relax: (r) => ({ ...r, earliestStartMinutes: null }),
  },
  {
    ruleKey: 'latestEndMinutes',
    label: 'Remove latest end time',
    description: 'Allow classes ending later than your current latest end cutoff.',
    isActive: (r) => r.latestEndMinutes !== null,
    relax: (r) => ({ ...r, latestEndMinutes: null }),
  },
  {
    ruleKey: 'maxLabsPerDay',
    label: 'Remove daily lab cap',
    description: 'Allow more lab sessions per day than your current limit.',
    isActive: (r) => r.maxLabsPerDay !== null,
    relax: (r) => ({ ...r, maxLabsPerDay: null }),
  },
  {
    ruleKey: 'noBackToBackLabs',
    label: 'Allow back-to-back labs',
    description: 'Permit consecutive lab sessions with zero gap on the same day.',
    isActive: (r) => r.noBackToBackLabs,
    relax: (r) => ({ ...r, noBackToBackLabs: false }),
  },
  {
    ruleKey: 'blockedDays',
    label: 'Unblock restricted days',
    description: 'Allow classes on days currently marked as blocked.',
    isActive: (r) => r.blockedDays.length > 0,
    relax: (r) => ({ ...r, blockedDays: [] }),
  },
  {
    ruleKey: 'blockedWindows',
    label: 'Clear blocked time windows',
    description: 'Allow classes during your currently blocked time windows.',
    isActive: (r) => r.blockedWindows.some((w) => w.enabled),
    relax: (r) => ({
      ...r,
      blockedWindows: r.blockedWindows.map((w) => ({ ...w, enabled: false })),
    }),
  },
  {
    ruleKey: 'minGapMinutes',
    label: 'Remove minimum class gap',
    description: 'Allow back-to-back classes with less gap than your current minimum.',
    isActive: (r) => r.minGapMinutes > 0,
    relax: (r) => ({ ...r, minGapMinutes: 0 }),
  },
  {
    ruleKey: 'excludeConsentRequired',
    label: 'Include consent-required sections',
    description: 'Allow sections that require instructor consent (COI) with a warning.',
    isActive: (r) => r.excludeConsentRequired,
    relax: (r) => ({ ...r, excludeConsentRequired: false }),
  },
  {
    ruleKey: 'excludeFullSections',
    label: 'Include full sections',
    description: 'Allow sections with 0 available seats (useful for waitlist planning).',
    isActive: (r) => r.excludeFullSections,
    relax: (r) => ({ ...r, excludeFullSections: false }),
  },
  {
    ruleKey: 'excludeTbaTimes',
    label: 'Include TBA schedules',
    description: 'Allow sections with TBA meeting times.',
    isActive: (r) => r.excludeTbaTimes,
    relax: (r) => ({ ...r, excludeTbaTimes: false }),
  },
  {
    ruleKey: 'excludedInstructors',
    label: 'Clear excluded instructors',
    description: 'Allow sections taught by instructors currently on your exclude list.',
    isActive: (r) => r.excludedInstructors.length > 0,
    relax: (r) => ({ ...r, excludedInstructors: [] }),
  },
  {
    ruleKey: 'maxContactHoursPerDay',
    label: 'Remove daily contact hour cap',
    description: 'Allow more total class/lab hours per day.',
    isActive: (r) => r.maxContactHoursPerDay !== null,
    relax: (r) => ({ ...r, maxContactHoursPerDay: null }),
  },
  {
    ruleKey: 'maxAcademicUnitsPerDay',
    label: 'Remove daily academic unit cap',
    description: 'Allow more academic units of courses meeting on the same day.',
    isActive: (r) => r.maxAcademicUnitsPerDay !== null,
    relax: (r) => ({ ...r, maxAcademicUnitsPerDay: null }),
  },
  {
    ruleKey: 'allowedActivities',
    label: 'Allow all course activities',
    description: 'Remove activity restrictions so all activities for selected courses are considered.',
    isActive: (r) =>
      Object.values(r.allowedActivities).some((acts) => acts.length > 0),
    relax: (r) => ({ ...r, allowedActivities: {} }),
  },
  {
    ruleKey: 'lockedBundles',
    label: 'Unlock pinned sections',
    description: 'Allow alternative sections instead of strictly requiring pinned sections.',
    isActive: (r) => Object.keys(r.lockedBundles).length > 0,
    relax: (r) => ({ ...r, lockedBundles: {} }),
  },
  {
    ruleKey: 'excludedBundleIds',
    label: 'Clear excluded sections',
    description: 'Re-include sections currently marked as excluded.',
    isActive: (r) => r.excludedBundleIds.length > 0,
    relax: (r) => ({ ...r, excludedBundleIds: [] }),
  },
  {
    ruleKey: 'coursePairRules',
    label: 'Disable course pair separation rules',
    description: 'Allow paired courses currently restricted by NOT_SAME_DAY to share days.',
    isActive: (r) =>
      r.coursePairRules.some((p) => p.enabled && p.mode === 'NOT_SAME_DAY'),
    relax: (r) => ({
      ...r,
      coursePairRules: r.coursePairRules.map((p) =>
        p.mode === 'NOT_SAME_DAY' ? { ...p, enabled: false } : p,
      ),
    }),
  },
  {
    ruleKey: 'courseDayAffinityRules',
    label: 'Disable course day-avoidance rules',
    description: 'Allow courses to meet on days currently marked to avoid.',
    isActive: (r) =>
      r.courseDayAffinityRules.some((a) => a.enabled && a.avoidDays.length > 0),
    relax: (r) => ({
      ...r,
      courseDayAffinityRules: r.courseDayAffinityRules.map((a) => ({
        ...a,
        enabled: false,
      })),
    }),
  },
];

export function computeRuleRelaxationDiagnostics(
  input: SolverInput,
  solveFn: (subInput: SolverInput) => SolverOutput,
): RuleRelaxationSuggestion[] {
  const suggestions: RuleRelaxationSuggestion[] = [];

  for (const candidate of RELAXATION_CANDIDATES) {
    if (!candidate.isActive(input.rules)) {
      continue;
    }

    const subOutput = solveFn({
      ...input,
      rules: candidate.relax(input.rules),
      maxResults: 1,
      computeDiagnosticsOnEmpty: false,
    });

    if (subOutput.totalValidFound > 0) {
      suggestions.push({
        ruleKey: candidate.ruleKey,
        label: candidate.label,
        unlockedCount: subOutput.totalValidFound,
        description: candidate.description,
      });
    }
  }

  suggestions.sort((a, b) =>
    b.unlockedCount !== a.unlockedCount
      ? b.unlockedCount - a.unlockedCount
      : a.ruleKey.localeCompare(b.ruleKey),
  );

  return suggestions;
}
