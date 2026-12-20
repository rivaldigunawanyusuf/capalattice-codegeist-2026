/**
 * Forge lifecycle trigger for avi:forge:installed:app and avi:forge:upgraded:app.
 * Runs idempotent TiDB/MySQL schema migrations via single-statement Forge SQL calls.
 */

import { runForgeMigrations, runMigrationsWithExecutor } from '../db/migrations';
import type { SqlExecutor } from '../db/sqlClient';

export interface AppLifecycleEvent {
  context?: {
    cloudId?: string;
    moduleKey?: string;
  };
  eventType?: string;
}

export interface MigrationTriggerResult {
  applied: string[];
}

export function createMigrationTrigger(
  executor?: SqlExecutor,
): (event: AppLifecycleEvent) => Promise<MigrationTriggerResult> {
  return async (_event: AppLifecycleEvent): Promise<MigrationTriggerResult> => {
    const applied = executor
      ? await runMigrationsWithExecutor(executor)
      : await runForgeMigrations();
    return { applied };
  };
}

export const migrationTriggerHandler = createMigrationTrigger();
