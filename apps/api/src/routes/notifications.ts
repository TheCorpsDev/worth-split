import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { pool } from '../db/pool.js';
import { sendDomainError } from '../http/errors.js';
import type { Mailer } from '../services/mailer.js';

// Absent means unchanged, so the screen can save one switch at a time.
const preferences = z.object({ staleReminder: z.boolean().optional(), plannedDue: z.boolean().optional() })
  .refine((value) => value.staleReminder !== undefined || value.plannedDue !== undefined);

/** E-mail notification switches. All off by default; each user decides for their own account. */
export function registerNotificationRoutes(app: FastifyInstance, mailer: Mailer): void {
  const read = async (userId: string) => {
    const result = await pool.query<{ staleReminder: boolean; plannedDue: boolean }>(
      'SELECT notify_stale_reminder AS "staleReminder", notify_planned_due AS "plannedDue" FROM user_settings WHERE user_id=$1', [userId]);
    return { emailAvailable: mailer.enabled, staleReminder: result.rows[0]?.staleReminder ?? false, plannedDue: result.rows[0]?.plannedDue ?? false };
  };

  app.get('/api/notifications', { preHandler: requireAuth }, async (request) => read(request.userId));

  app.put('/api/notifications', { preHandler: requireAuth }, async (request, reply) => {
    const input = preferences.parse(request.body);
    if ((input.staleReminder || input.plannedDue) && !mailer.enabled) return sendDomainError(reply, new Error('MAIL_NOT_CONFIGURED'));
    // Switching the reminder on starts the 7 days from now; switching it off keeps the date, so a quick off/on does not restart the wait.
    await pool.query(
      `INSERT INTO user_settings (user_id, notify_stale_reminder, stale_reminder_sent_at, notify_planned_due)
       VALUES ($1, COALESCE($2::boolean, false), CASE WHEN $2::boolean THEN now() END, COALESCE($3::boolean, false))
       ON CONFLICT (user_id) DO UPDATE SET
         stale_reminder_sent_at = CASE WHEN $2::boolean AND NOT user_settings.notify_stale_reminder THEN now() ELSE user_settings.stale_reminder_sent_at END,
         notify_stale_reminder = COALESCE($2::boolean, user_settings.notify_stale_reminder),
         notify_planned_due = COALESCE($3::boolean, user_settings.notify_planned_due)`,
      [request.userId, input.staleReminder ?? null, input.plannedDue ?? null],
    );
    return read(request.userId);
  });
}
