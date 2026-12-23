import { DEFAULT_OPTIMIZATION_WEIGHTS, DEFAULT_RULE_SET } from '../types/rules.ts';
import type { RuleSet, RuleTemplate } from '../types/rules.ts';
import type { SchedyulBackupFile, WorkspaceState } from '../types/storage.ts';

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Recursively clones plain objects and arrays while stripping own
 * `"__proto__"`, `"constructor"`, and `"prototype"` keys.
 */
export function sanitizeParsedJson<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeParsedJson(item)) as unknown as T;
  }

  if (value !== null && typeof value === 'object') {
    const safeEntries: Array<[string, unknown]> = [];
    for (const [key, entryValue] of Object.entries(value as Record<string, unknown>)) {
      if (DANGEROUS_KEYS.has(key)) {
        continue;
      }
      safeEntries.push([key, sanitizeParsedJson(entryValue)]);
    }
    return Object.fromEntries(safeEntries) as T;
  }

  return value;
}

/**
 * Hydrates a partial or legacy RuleSet against DEFAULT_RULE_SET and nested DEFAULT_OPTIMIZATION_WEIGHTS.
 */
export function hydrateRuleSet(rawRules?: Partial<RuleSet> | null): RuleSet {
  const base = structuredClone(DEFAULT_RULE_SET);
  if (!isPlainObject(rawRules)) {
    return base;
  }

  const sanitized = sanitizeParsedJson(rawRules);

  return {
    ...base,
    ...sanitized,
    blockedDays: Array.isArray(sanitized.blockedDays)
      ? [...sanitized.blockedDays]
      : base.blockedDays,
    blockedWindows: Array.isArray(sanitized.blockedWindows)
      ? structuredClone(sanitized.blockedWindows)
      : base.blockedWindows,
    lockedBundles: isPlainObject(sanitized.lockedBundles)
      ? { ...sanitized.lockedBundles }
      : base.lockedBundles,
    excludedBundleIds: Array.isArray(sanitized.excludedBundleIds)
      ? [...sanitized.excludedBundleIds]
      : base.excludedBundleIds,
    allowedActivities: isPlainObject(sanitized.allowedActivities)
      ? structuredClone(sanitized.allowedActivities)
      : base.allowedActivities,
    preferredInstructors: Array.isArray(sanitized.preferredInstructors)
      ? [...sanitized.preferredInstructors]
      : base.preferredInstructors,
    excludedInstructors: Array.isArray(sanitized.excludedInstructors)
      ? [...sanitized.excludedInstructors]
      : base.excludedInstructors,
    coursePairRules: Array.isArray(sanitized.coursePairRules)
      ? structuredClone(sanitized.coursePairRules)
      : base.coursePairRules,
    courseDayAffinityRules: Array.isArray(sanitized.courseDayAffinityRules)
      ? structuredClone(sanitized.courseDayAffinityRules)
      : base.courseDayAffinityRules,
    priorityRules: Array.isArray(sanitized.priorityRules)
      ? structuredClone(sanitized.priorityRules)
      : base.priorityRules,
    weights: {
      ...DEFAULT_OPTIMIZATION_WEIGHTS,
      ...(isPlainObject(sanitized.weights) ? sanitized.weights : {}),
    },
  };
}

/**
 * Deep-clones and hydrates a WorkspaceState so rule fields and arrays are always well-formed.
 */
export function hydrateWorkspaceState(rawState: WorkspaceState): WorkspaceState {
  const cloned = sanitizeParsedJson(structuredClone(rawState));
  return {
    catalog: {
      schemaVersion: 1,
      termId: cloned.catalog.termId ?? null,
      updatedAt:
        typeof cloned.catalog.updatedAt === 'string'
          ? cloned.catalog.updatedAt
          : new Date().toISOString(),
      courses: isPlainObject(cloned.catalog.courses) ? cloned.catalog.courses : {},
      watchlist: Array.isArray(cloned.catalog.watchlist) ? [...cloned.catalog.watchlist] : [],
    },
    selectedCourseCodes: Array.isArray(cloned.selectedCourseCodes)
      ? cloned.selectedCourseCodes.filter(
          (code) => typeof code === 'string' && code.trim() !== '' && !DANGEROUS_KEYS.has(code),
        )
      : [],
    activeRules: hydrateRuleSet(cloned.activeRules),
    ruleTemplates: Array.isArray(cloned.ruleTemplates)
      ? cloned.ruleTemplates.map(
          (tpl): RuleTemplate => ({
            ...tpl,
            rules: hydrateRuleSet(tpl?.rules),
          }),
        )
      : [],
    savedPlans: Array.isArray(cloned.savedPlans) ? cloned.savedPlans : [],
    activePlanId: cloned.activePlanId ?? null,
  };
}

/**
 * Creates a clean initial WorkspaceState with an empty catalog and default rule set.
 */
export function createEmptyWorkspaceState(): WorkspaceState {
  return {
    catalog: {
      schemaVersion: 1,
      termId: null,
      updatedAt: new Date().toISOString(),
      courses: {},
      watchlist: [],
    },
    selectedCourseCodes: [],
    activeRules: hydrateRuleSet(DEFAULT_RULE_SET),
    ruleTemplates: [],
    savedPlans: [],
    activePlanId: null,
  };
}

/**
 * Serializes a WorkspaceState into a versioned `.schedyul.json` backup envelope.
 */
export function exportBackup(state: WorkspaceState): SchedyulBackupFile {
  return {
    format: 'schedyul-backup',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    state: hydrateWorkspaceState(state),
  };
}

/**
 * Parses and validates a `.schedyul.json` backup payload, hydrating rule defaults.
 */
export function parseBackup(jsonText: string): SchedyulBackupFile {
  if (typeof jsonText !== 'string' || jsonText.trim() === '') {
    throw new Error('Backup file is empty.');
  }

  let parsed: unknown;
  try {
    parsed = sanitizeParsedJson(JSON.parse(jsonText));
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid backup JSON: ${reason}`);
  }

  if (!isPlainObject(parsed)) {
    throw new Error('Backup payload must be a JSON object.');
  }

  if (parsed.format !== 'schedyul-backup') {
    throw new Error(
      `Unsupported backup format "${String(parsed.format)}"; expected "schedyul-backup".`,
    );
  }

  if (parsed.schemaVersion !== 1) {
    throw new Error(
      `Unsupported backup schemaVersion "${String(parsed.schemaVersion)}"; expected 1.`,
    );
  }

  const rawState = parsed.state;
  if (!isPlainObject(rawState)) {
    throw new Error('Backup file is missing a valid "state" object.');
  }

  const rawCatalog = rawState.catalog;
  if (
    !isPlainObject(rawCatalog) ||
    rawCatalog.schemaVersion !== 1 ||
    !isPlainObject(rawCatalog.courses)
  ) {
    throw new Error(
      'Backup state is missing a valid "catalog" (requires schemaVersion: 1 and courses map).',
    );
  }

  if (!Array.isArray(rawState.selectedCourseCodes)) {
    throw new Error('Backup state "selectedCourseCodes" must be an array.');
  }
  for (let i = 0; i < rawState.selectedCourseCodes.length; i += 1) {
    const code = rawState.selectedCourseCodes[i];
    if (typeof code !== 'string' || code.trim() === '' || DANGEROUS_KEYS.has(code)) {
      throw new Error(
        `Backup state "selectedCourseCodes[${i}]" must be a valid non-empty course code string.`,
      );
    }
  }

  if (!isPlainObject(rawState.activeRules)) {
    throw new Error('Backup state "activeRules" must be an object.');
  }

  if (!Array.isArray(rawState.ruleTemplates)) {
    throw new Error('Backup state "ruleTemplates" must be an array.');
  }
  for (let i = 0; i < rawState.ruleTemplates.length; i += 1) {
    const tpl = rawState.ruleTemplates[i];
    if (
      !isPlainObject(tpl) ||
      typeof tpl.id !== 'string' ||
      typeof tpl.name !== 'string' ||
      !isPlainObject(tpl.rules)
    ) {
      throw new Error(
        `Backup state "ruleTemplates[${i}]" must be an object with string "id", string "name", and object "rules".`,
      );
    }
  }

  if (!Array.isArray(rawState.savedPlans)) {
    throw new Error('Backup state "savedPlans" must be an array.');
  }
  for (let i = 0; i < rawState.savedPlans.length; i += 1) {
    const plan = rawState.savedPlans[i];
    if (
      !isPlainObject(plan) ||
      typeof plan.id !== 'string' ||
      typeof plan.name !== 'string' ||
      !isPlainObject(plan.schedule) ||
      !Array.isArray(plan.schedule.bundles)
    ) {
      throw new Error(
        `Backup state "savedPlans[${i}]" must be an object with string "id", string "name", and valid "schedule" object containing a "bundles" array.`,
      );
    }
  }

  if (rawState.activePlanId !== null && typeof rawState.activePlanId !== 'string') {
    throw new Error('Backup state "activePlanId" must be a string or null.');
  }

  const hydratedState = hydrateWorkspaceState(rawState as unknown as WorkspaceState);

  return {
    format: 'schedyul-backup',
    schemaVersion: 1,
    exportedAt:
      typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
    state: hydratedState,
  };
}
