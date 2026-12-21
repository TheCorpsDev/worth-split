import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { pool } from '../db/pool.js';
import { sendDomainError } from '../http/errors.js';
import type { Mailer } from '../services/mailer.js';

const preferences = z.object({ staleReminder: z.boolean() });

/** E-mail notification switches. All off by default; each user decides for their own account. */
export function registerNotificationRoutes(app: FastifyInstance, mailer: Mailer): void {
  const read = async (userId: string) => {
    const result = await pool.query<{ staleReminder: boolean }>('SELECT notify_stale_reminder AS "staleReminder" FROM user_settings WHERE user_id=$1', [userId]);
    return { emailAvailable: mailer.enabled, staleReminder: result.rows[0]?.staleReminder ?? false };
  };

  app.get('/api/notifications', { preHandler: requireAuth }, async (request) => read(request.userId));

  app.put('/api/notifications', { preHandler: requireAuth }, async (request, reply) => {
    const input = preferences.parse(request.body);
    if (input.staleReminder && !mailer.enabled) return sendDomainError(reply, new Error('MAIL_NOT_CONFIGURED'));
    // Switching on starts the 7 days from now; switching off keeps the date, so a quick off/on does not restart the wait.
    await pool.query(
      `INSERT INTO user_settings (user_id, notify_stale_reminder, stale_reminder_sent_at)
       VALUES ($1, $2, CASE WHEN $2 THEN now() END)
       ON CONFLICT (user_id) DO UPDATE SET
         stale_reminder_sent_at = CASE WHEN $2 AND NOT user_settings.notify_stale_reminder THEN now() ELSE user_settings.stale_reminder_sent_at END,
         notify_stale_reminder = $2`,
      [request.userId, input.staleReminder],
    );
    return read(request.userId);
  });
}
