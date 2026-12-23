import type { CourseCatalog } from './course.ts';
import type { RuleSet, RuleTemplate } from './rules.ts';
import type { SchedulePlan } from './schedule.ts';

export interface WorkspaceState {
  catalog: CourseCatalog;
  selectedCourseCodes: string[];
  activeRules: RuleSet;
  ruleTemplates: RuleTemplate[];
  savedPlans: SchedulePlan[];
  activePlanId: string | null;
}

/**
 * Versioned portable snapshot (.schedyul.json) for offline backups
 * and private classmate sharing without any cloud backend.
 */
export interface SchedyulBackupFile {
  format: 'schedyul-backup';
  schemaVersion: 1;
  exportedAt: string;
  state: WorkspaceState;
}

export interface IStorageRepository {
  loadWorkspace(): Promise<WorkspaceState | null>;
  saveWorkspace(state: WorkspaceState): Promise<void>;
  saveCatalog(catalog: CourseCatalog): Promise<void>;
  savePlans(plans: SchedulePlan[]): Promise<void>;
  saveRuleTemplates(templates: RuleTemplate[]): Promise<void>;
  clearAll(): Promise<void>;
  exportBackup(state: WorkspaceState): SchedyulBackupFile;
  parseBackup(jsonText: string): SchedyulBackupFile;
}
