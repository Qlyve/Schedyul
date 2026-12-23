import { describe, it, expect } from 'vitest';
import { loadSampleCatalog } from '../../src/adapters/index.ts';
import { solveSchedulesCore } from '../../src/solver/index.ts';
import {
  createEmptyWorkspaceState,
  createInMemoryStorageRepository,
  createStorageRepository,
  exportBackup,
  hydrateRuleSet,
  parseBackup,
} from '../../src/store/index.ts';
import {
  DEFAULT_OPTIMIZATION_WEIGHTS,
  DEFAULT_RULE_SET,
} from '../../src/types/index.ts';
import type {
  IStorageRepository,
  RuleSet,
  RuleTemplate,
  SchedulePlan,
  WorkspaceState,
} from '../../src/types/index.ts';

function buildSampleWorkspace(): WorkspaceState {
  const { catalog } = loadSampleCatalog();
  const cs = catalog.courses['CS 101'];
  const lang = catalog.courses['LANG 10'];
  const output = solveSchedulesCore({
    courses: [cs, lang],
    rules: DEFAULT_RULE_SET,
    maxResults: 5,
  });

  const planA: SchedulePlan = {
    id: 'plan-a',
    name: 'Plan A',
    notes: 'Primary timetable',
    schedule: output.schedules[0],
    createdAt: '2026-12-23T00:00:00.000Z',
    updatedAt: '2026-12-23T00:00:00.000Z',
  };

  const template: RuleTemplate = {
    id: 'tpl-1',
    name: 'No Saturday',
    description: 'Keep Saturdays free',
    rules: {
      ...DEFAULT_RULE_SET,
      blockedDays: ['SAT'],
      weights: { ...DEFAULT_OPTIMIZATION_WEIGHTS, preferMorning: 3 },
    },
    createdAt: '2026-12-23T00:00:00.000Z',
    updatedAt: '2026-12-23T00:00:00.000Z',
  };

  return {
    catalog,
    selectedCourseCodes: ['CS 101', 'LANG 10'],
    activeRules: {
      ...DEFAULT_RULE_SET,
      blockedDays: ['SAT'],
      weights: { ...DEFAULT_OPTIMIZATION_WEIGHTS, compactDays: 5 },
    },
    ruleTemplates: [template],
    savedPlans: [planA],
    activePlanId: 'plan-a',
  };
}

describe.each<[string, () => IStorageRepository]>([
  ['createStorageRepository (jsdom fallback)', () => createStorageRepository()],
  ['createInMemoryStorageRepository', () => createInMemoryStorageRepository()],
])('store/repository (%s)', (_label, factory) => {
  it('performs full workspace CRUD round-trip and clearAll', async () => {
    const repo = factory();
    expect(await repo.loadWorkspace()).toBeNull();

    const state = buildSampleWorkspace();
    await repo.saveWorkspace(state);

    // Mutating caller object after save must not affect persisted state
    state.selectedCourseCodes.push('HIST 99');

    const loaded = await repo.loadWorkspace();
    expect(loaded).not.toBeNull();
    expect(loaded!.selectedCourseCodes).toEqual(['CS 101', 'LANG 10']);
    expect(Object.keys(loaded!.catalog.courses)).toHaveLength(6);
    expect(loaded!.savedPlans).toHaveLength(1);
    expect(loaded!.savedPlans[0].id).toBe('plan-a');
    expect(loaded!.ruleTemplates).toHaveLength(1);
    expect(loaded!.activePlanId).toBe('plan-a');
    expect(loaded!.activeRules.blockedDays).toEqual(['SAT']);
    expect(loaded!.activeRules.weights.compactDays).toBe(5);

    await repo.clearAll();
    expect(await repo.loadWorkspace()).toBeNull();
  });

  it('serializes concurrent partial saves without lost updates', async () => {
    const repo = factory();
    const state = buildSampleWorkspace();

    // Fire saveCatalog, savePlans, saveRuleTemplates concurrently
    await Promise.all([
      repo.saveCatalog(state.catalog),
      repo.savePlans(state.savedPlans),
      repo.saveRuleTemplates(state.ruleTemplates),
    ]);

    const loaded = await repo.loadWorkspace();
    expect(loaded).not.toBeNull();
    expect(Object.keys(loaded!.catalog.courses)).toHaveLength(6);
    expect(loaded!.savedPlans).toHaveLength(1);
    expect(loaded!.savedPlans[0].name).toBe('Plan A');
    expect(loaded!.ruleTemplates).toHaveLength(1);
    expect(loaded!.ruleTemplates[0].name).toBe('No Saturday');
  });

  it('hydrates partial/legacy activeRules and ruleTemplates against defaults on load', async () => {
    const repo = factory();
    const empty = createEmptyWorkspaceState();
    const legacyState: WorkspaceState = {
      ...empty,
      activeRules: {
        earliestStartMinutes: 480,
        weights: { preferMorning: 4 },
      } as unknown as RuleSet,
      ruleTemplates: [
        {
          id: 'legacy-tpl',
          name: 'Legacy',
          description: 'Partial rule fields',
          rules: { excludeConsentRequired: true } as unknown as RuleSet,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    };

    await repo.saveWorkspace(legacyState);
    const loaded = await repo.loadWorkspace();
    expect(loaded).not.toBeNull();
    expect(loaded!.activeRules.earliestStartMinutes).toBe(480);
    expect(loaded!.activeRules.academicLabsOnly).toBe(true);
    expect(loaded!.activeRules.minGapMinutes).toBe(0);
    expect(loaded!.activeRules.weights).toEqual({
      ...DEFAULT_OPTIMIZATION_WEIGHTS,
      preferMorning: 4,
    });
    expect(loaded!.ruleTemplates[0].rules.excludeConsentRequired).toBe(true);
    expect(loaded!.ruleTemplates[0].rules.weights).toEqual(DEFAULT_OPTIMIZATION_WEIGHTS);
  });
});

describe('store/backup (.schedyul.json export & parse)', () => {
  it('round-trips exportBackup and parseBackup with rule hydration', () => {
    const repo = createInMemoryStorageRepository();
    const state = buildSampleWorkspace();

    const backup = repo.exportBackup(state);
    expect(backup.format).toBe('schedyul-backup');
    expect(backup.schemaVersion).toBe(1);
    expect(typeof backup.exportedAt).toBe('string');

    const json = JSON.stringify(backup);
    const parsed = repo.parseBackup(json);
    expect(parsed.format).toBe('schedyul-backup');
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.state.selectedCourseCodes).toEqual(['CS 101', 'LANG 10']);
    expect(parsed.state.savedPlans).toHaveLength(1);
    expect(parsed.state.activeRules.weights.compactDays).toBe(5);

    // Partial rule fields inside backup JSON are hydrated against defaults
    const rawObj = JSON.parse(json) as {
      format: string;
      schemaVersion: number;
      state: Record<string, unknown>;
    };
    rawObj.state.activeRules = { blockedDays: ['MON'], weights: { preferAfternoon: 2 } };
    const hydrated = parseBackup(JSON.stringify(rawObj));
    expect(hydrated.state.activeRules.blockedDays).toEqual(['MON']);
    expect(hydrated.state.activeRules.academicLabsOnly).toBe(true);
    expect(hydrated.state.activeRules.weights).toEqual({
      ...DEFAULT_OPTIMIZATION_WEIGHTS,
      preferAfternoon: 2,
    });
  });

  it('hydrateRuleSet fills missing top-level and nested weight defaults', () => {
    const hydrated = hydrateRuleSet({
      minGapMinutes: 15,
      weights: { minimizeGaps: 10 } as RuleSet['weights'],
    });
    expect(hydrated.minGapMinutes).toBe(15);
    expect(hydrated.blockedDays).toEqual([]);
    expect(hydrated.weights).toEqual({
      ...DEFAULT_OPTIMIZATION_WEIGHTS,
      minimizeGaps: 10,
    });
  });

  it('rejects empty, malformed, wrong-format, wrong-version, and incomplete backup payloads', () => {
    const validBackup = exportBackup(createEmptyWorkspaceState());

    expect(() => parseBackup('')).toThrow(/empty/i);
    expect(() => parseBackup('{bad-json')).toThrow(/Invalid backup JSON/i);
    expect(() => parseBackup('[]')).toThrow(/JSON object/i);

    expect(() =>
      parseBackup(JSON.stringify({ ...validBackup, format: 'other-app' })),
    ).toThrow(/format/i);

    expect(() =>
      parseBackup(JSON.stringify({ ...validBackup, schemaVersion: 2 })),
    ).toThrow(/schemaVersion/i);

    expect(() =>
      parseBackup(JSON.stringify({ format: 'schedyul-backup', schemaVersion: 1 })),
    ).toThrow(/state/i);

    expect(() =>
      parseBackup(
        JSON.stringify({
          ...validBackup,
          state: { ...validBackup.state, catalog: { schemaVersion: 2, courses: {} } },
        }),
      ),
    ).toThrow(/catalog/i);

    expect(() =>
      parseBackup(
        JSON.stringify({
          ...validBackup,
          state: { ...validBackup.state, selectedCourseCodes: 'CS 101' },
        }),
      ),
    ).toThrow(/selectedCourseCodes/i);

    expect(() =>
      parseBackup(
        JSON.stringify({
          ...validBackup,
          state: { ...validBackup.state, activeRules: null },
        }),
      ),
    ).toThrow(/activeRules/i);

    expect(() =>
      parseBackup(
        JSON.stringify({
          ...validBackup,
          state: { ...validBackup.state, ruleTemplates: {} },
        }),
      ),
    ).toThrow(/ruleTemplates/i);

    expect(() =>
      parseBackup(
        JSON.stringify({
          ...validBackup,
          state: { ...validBackup.state, savedPlans: null },
        }),
      ),
    ).toThrow(/savedPlans/i);

    expect(() =>
      parseBackup(
        JSON.stringify({
          ...validBackup,
          state: { ...validBackup.state, activePlanId: 123 },
        }),
      ),
    ).toThrow(/activePlanId/i);

    // Malformed array element checks
    expect(() =>
      parseBackup(
        JSON.stringify({
          ...validBackup,
          state: { ...validBackup.state, selectedCourseCodes: [123] },
        }),
      ),
    ).toThrow(/selectedCourseCodes\[0\]/i);

    expect(() =>
      parseBackup(
        JSON.stringify({
          ...validBackup,
          state: { ...validBackup.state, selectedCourseCodes: ['constructor'] },
        }),
      ),
    ).toThrow(/selectedCourseCodes\[0\]/i);

    expect(() =>
      parseBackup(
        JSON.stringify({
          ...validBackup,
          state: { ...validBackup.state, ruleTemplates: [null, {}] },
        }),
      ),
    ).toThrow(/ruleTemplates\[0\]/i);

    expect(() =>
      parseBackup(
        JSON.stringify({
          ...validBackup,
          state: { ...validBackup.state, savedPlans: [{}] },
        }),
      ),
    ).toThrow(/savedPlans\[0\]/i);
  });

  it('strips own __proto__, constructor, and prototype keys when parsing backups', () => {
    const base = exportBackup(createEmptyWorkspaceState());
    const rawJson = JSON.stringify(base).replace(
      '"activeRules":{',
      '"__proto__":{"polluted":true},"constructor":{"polluted":true},"prototype":{"polluted":true},"activeRules":{"__proto__":{"pollutedRule":true},"constructor":{"x":1},"prototype":{"y":2},',
    );

    const parsed = parseBackup(rawJson);
    const hasOwn = Object.prototype.hasOwnProperty;
    expect(hasOwn.call(parsed, '__proto__')).toBe(false);
    expect(hasOwn.call(parsed, 'constructor')).toBe(false);
    expect(hasOwn.call(parsed, 'prototype')).toBe(false);
    expect(hasOwn.call(parsed.state.activeRules, '__proto__')).toBe(false);
    expect(hasOwn.call(parsed.state.activeRules, 'constructor')).toBe(false);
    expect(hasOwn.call(parsed.state.activeRules, 'prototype')).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).pollutedRule).toBeUndefined();
  });
});
