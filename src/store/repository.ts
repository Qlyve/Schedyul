import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { CourseCatalog } from '../types/course.ts';
import type { RuleTemplate } from '../types/rules.ts';
import type { SchedulePlan } from '../types/schedule.ts';
import type {
  IStorageRepository,
  SchedyulBackupFile,
  WorkspaceState,
} from '../types/storage.ts';
import {
  createEmptyWorkspaceState,
  exportBackup as exportBackupFile,
  hydrateWorkspaceState,
  parseBackup as parseBackupFile,
} from './backup.ts';

const DB_NAME = 'schedyul-db';
const DB_VERSION = 1;
const WORKSPACE_STORE = 'workspace';
const WORKSPACE_KEY = 'default';

interface SchedyulDbSchema extends DBSchema {
  workspace: {
    key: string;
    value: WorkspaceState;
  };
}

class InMemoryStorageRepository implements IStorageRepository {
  private memoryState: WorkspaceState | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  private enqueue<T>(task: () => Promise<T> | T): Promise<T> {
    const run = this.writeQueue.then(task, task);
    this.writeQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async loadWorkspace(): Promise<WorkspaceState | null> {
    await this.writeQueue;
    if (this.memoryState === null) {
      return null;
    }
    return hydrateWorkspaceState(this.memoryState);
  }

  async saveWorkspace(state: WorkspaceState): Promise<void> {
    return this.enqueue(() => {
      this.memoryState = hydrateWorkspaceState(state);
    });
  }

  async saveCatalog(catalog: CourseCatalog): Promise<void> {
    return this.enqueue(() => {
      const current = this.memoryState
        ? hydrateWorkspaceState(this.memoryState)
        : createEmptyWorkspaceState();
      current.catalog = structuredClone(catalog);
      this.memoryState = current;
    });
  }

  async savePlans(plans: SchedulePlan[]): Promise<void> {
    return this.enqueue(() => {
      const current = this.memoryState
        ? hydrateWorkspaceState(this.memoryState)
        : createEmptyWorkspaceState();
      current.savedPlans = structuredClone(plans);
      this.memoryState = current;
    });
  }

  async saveRuleTemplates(templates: RuleTemplate[]): Promise<void> {
    return this.enqueue(() => {
      const current = this.memoryState
        ? hydrateWorkspaceState(this.memoryState)
        : createEmptyWorkspaceState();
      current.ruleTemplates = hydrateWorkspaceState({
        ...current,
        ruleTemplates: templates,
      }).ruleTemplates;
      this.memoryState = current;
    });
  }

  async clearAll(): Promise<void> {
    return this.enqueue(() => {
      this.memoryState = null;
    });
  }

  exportBackup(state: WorkspaceState): SchedyulBackupFile {
    return exportBackupFile(state);
  }

  parseBackup(jsonText: string): SchedyulBackupFile {
    return parseBackupFile(jsonText);
  }
}

/**
 * Browser IndexedDB-backed workspace repository (`schedyul-db`) with automatic
 * in-memory fallback when `indexedDB` is unavailable (e.g. jsdom unit tests).
 * All mutating operations are serialized through an internal async write queue.
 */
export class IdbStorageRepository implements IStorageRepository {
  private dbPromise: Promise<IDBPDatabase<SchedyulDbSchema>> | null = null;
  private readonly fallback = new InMemoryStorageRepository();
  private writeQueue: Promise<void> = Promise.resolve();

  private hasIndexedDb(): boolean {
    return typeof indexedDB !== 'undefined';
  }

  private getDb(): Promise<IDBPDatabase<SchedyulDbSchema>> {
    if (!this.dbPromise) {
      this.dbPromise = openDB<SchedyulDbSchema>(DB_NAME, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains(WORKSPACE_STORE)) {
            db.createObjectStore(WORKSPACE_STORE);
          }
        },
      });
    }
    return this.dbPromise;
  }

  private enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
    const run = this.writeQueue.then(task, task);
    this.writeQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async loadWorkspace(): Promise<WorkspaceState | null> {
    if (!this.hasIndexedDb()) {
      return this.fallback.loadWorkspace();
    }

    await this.writeQueue;
    const db = await this.getDb();
    const raw = await db.get(WORKSPACE_STORE, WORKSPACE_KEY);
    if (!raw) {
      return null;
    }
    return hydrateWorkspaceState(raw);
  }

  async saveWorkspace(state: WorkspaceState): Promise<void> {
    if (!this.hasIndexedDb()) {
      return this.fallback.saveWorkspace(state);
    }

    return this.enqueueWrite(async () => {
      const db = await this.getDb();
      const hydrated = hydrateWorkspaceState(state);
      const tx = db.transaction(WORKSPACE_STORE, 'readwrite');
      await tx.store.put(hydrated, WORKSPACE_KEY);
      await tx.done;
    });
  }

  async saveCatalog(catalog: CourseCatalog): Promise<void> {
    if (!this.hasIndexedDb()) {
      return this.fallback.saveCatalog(catalog);
    }

    return this.enqueueWrite(async () => {
      const db = await this.getDb();
      const tx = db.transaction(WORKSPACE_STORE, 'readwrite');
      const existing = await tx.store.get(WORKSPACE_KEY);
      const next = existing ? hydrateWorkspaceState(existing) : createEmptyWorkspaceState();
      next.catalog = structuredClone(catalog);
      await tx.store.put(next, WORKSPACE_KEY);
      await tx.done;
    });
  }

  async savePlans(plans: SchedulePlan[]): Promise<void> {
    if (!this.hasIndexedDb()) {
      return this.fallback.savePlans(plans);
    }

    return this.enqueueWrite(async () => {
      const db = await this.getDb();
      const tx = db.transaction(WORKSPACE_STORE, 'readwrite');
      const existing = await tx.store.get(WORKSPACE_KEY);
      const next = existing ? hydrateWorkspaceState(existing) : createEmptyWorkspaceState();
      next.savedPlans = structuredClone(plans);
      await tx.store.put(next, WORKSPACE_KEY);
      await tx.done;
    });
  }

  async saveRuleTemplates(templates: RuleTemplate[]): Promise<void> {
    if (!this.hasIndexedDb()) {
      return this.fallback.saveRuleTemplates(templates);
    }

    return this.enqueueWrite(async () => {
      const db = await this.getDb();
      const tx = db.transaction(WORKSPACE_STORE, 'readwrite');
      const existing = await tx.store.get(WORKSPACE_KEY);
      const next = existing ? hydrateWorkspaceState(existing) : createEmptyWorkspaceState();
      next.ruleTemplates = hydrateWorkspaceState({
        ...next,
        ruleTemplates: templates,
      }).ruleTemplates;
      await tx.store.put(next, WORKSPACE_KEY);
      await tx.done;
    });
  }

  async clearAll(): Promise<void> {
    if (!this.hasIndexedDb()) {
      return this.fallback.clearAll();
    }

    return this.enqueueWrite(async () => {
      const db = await this.getDb();
      const tx = db.transaction(WORKSPACE_STORE, 'readwrite');
      await tx.store.clear();
      await tx.done;
    });
  }

  exportBackup(state: WorkspaceState): SchedyulBackupFile {
    return exportBackupFile(state);
  }

  parseBackup(jsonText: string): SchedyulBackupFile {
    return parseBackupFile(jsonText);
  }
}

export function createInMemoryStorageRepository(): IStorageRepository {
  return new InMemoryStorageRepository();
}

export function createStorageRepository(): IStorageRepository {
  return new IdbStorageRepository();
}
