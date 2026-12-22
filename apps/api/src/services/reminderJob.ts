import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';
import type { Mailer } from './mailer.js';
import { runBalanceReminders } from './balanceReminders.js';
import { runPlannedDueReminders } from './plannedDueReminders.js';
import { runStaleReminders } from './reminders.js';

const TICK_MS = 60 * 60_000;

/** Runs the reminders every hour until the returned function is called. */
export function startReminderJob(deps: { db: Pick<Pool, 'query'>; mailer: Mailer; log: FastifyBaseLogger; appOrigin: string }): () => void {
  if (!deps.mailer.enabled) return () => {};
  const fail = (error: unknown) => deps.log.error({ errorClass: error instanceof Error ? error.constructor.name : 'UnknownError' }, 'Reminder job failed');
  const run = () => { runStaleReminders(deps).catch(fail); runPlannedDueReminders(deps).catch(fail); runBalanceReminders(deps).catch(fail); };
  const first = setTimeout(run, 2 * 60_000);
  const timer = setInterval(run, TICK_MS);
  first.unref();
  timer.unref();
  return () => { clearTimeout(first); clearInterval(timer); };
}

