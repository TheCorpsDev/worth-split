import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';
import { errorClassOf, type Telemetry } from '../observability/telemetry.js';
import type { Mailer } from './mailer.js';
import { runBalanceReminders } from './balanceReminders.js';
import { runPlannedDueReminders } from './plannedDueReminders.js';
import { isSendingHours, runStaleReminders } from './reminders.js';

const TICK_MS = 60 * 60_000;

/** Runs the reminders every hour until the returned function is called. */
export function startReminderJob(deps: { db: Pick<Pool, 'query'>; mailer: Mailer; log: FastifyBaseLogger; appOrigin: string; telemetry: Telemetry }): () => void {
  if (!deps.mailer.enabled) return () => {};
  const pass = async (operation: string, work: (jobDeps: typeof deps) => Promise<number>) => {
    const startedAt = performance.now();
    const note = (errorClass: string | null) => deps.telemetry.record('job', {
      operation, status: errorClass ? 'failed' : 'success', error_class: errorClass, duration_ms: Math.round(performance.now() - startedAt),
    });
    try {
      await work(deps);
      note(null);
    } catch (error) {
      deps.log.error({ errorClass: errorClassOf(error) }, 'Reminder job failed');
      note(errorClassOf(error));
    }
  };
  const run = () => {
    // Fuori orario i promemoria non partono: un'esecuzione vuota non va contata.
    if (!isSendingHours(new Date())) return;
    void pass('job.reminders.stale', runStaleReminders);
    void pass('job.reminders.planned_due', runPlannedDueReminders);
    void pass('job.reminders.balance', runBalanceReminders);
  };
  const first = setTimeout(run, 2 * 60_000);
  const timer = setInterval(run, TICK_MS);
  first.unref();
  timer.unref();
  return () => { clearTimeout(first); clearInterval(timer); };
}

