import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';
import { message, greeting, type Recipient } from './passwordLinks.js';
import type { Mailer, MailMessage } from './mailer.js';

/** Days without a movement or a bank check before the reminder goes out (and between two reminders). */
export const STALE_DAYS = 7;
/** Reminders are only sent in the daytime, Italian time. */
const SEND_FROM_HOUR = 9;
const SEND_UNTIL_HOUR = 21;
const MAX_PER_RUN = 50;
const TICK_MS = 60 * 60_000;

const localHour = (date: Date) => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Rome' }).format(date));

/** The mail carries no amounts: a mailbox is not as private as the app. */
export const staleReminderEmail = (recipient: Recipient, appOrigin: string): MailMessage => message(
  recipient.email,
  'Ricordati di aggiornare i tuoi bucket',
  [
    greeting(recipient),
    `Sono passati almeno ${STALE_DAYS} giorni dall’ultimo aggiornamento. Se qualcosa è cambiato, registra i movimenti o controlla il saldo in banca: bastano due minuti.`,
  ],
  { label: 'Apri Worth Split', url: appOrigin.replace(/\/+$/, '') },
  'Ricevi questa email perché hai attivato i promemoria. Puoi disattivarli da Impostazioni → Notifiche.',
  { fallbackLink: false },
);

type Due = Recipient & { userId: string };

/**
 * Users who asked for the reminder and have been idle for STALE_DAYS: no
 * movement, no bank check and no earlier reminder (or switch-on) since then.
 */
export async function findStaleReminderRecipients(db: Pick<Pool, 'query'>, now: Date, limit = MAX_PER_RUN): Promise<Due[]> {
  const result = await db.query<Due>(
    `SELECT u.id AS "userId", u.email, u.first_name AS "firstName"
       FROM users u JOIN user_settings s ON s.user_id = u.id
      WHERE s.notify_stale_reminder AND u.is_active AND NOT u.must_change_password
        AND GREATEST(
              u.created_at,
              s.stale_reminder_sent_at,
              (SELECT max(o.occurred_at) FROM operations o WHERE o.user_id = u.id),
              (SELECT max(c.checked_at) FROM institution_checks c WHERE c.user_id = u.id)
            ) <= $1::timestamptz - make_interval(days => $2)
      ORDER BY u.id LIMIT $3`,
    [now.toISOString(), STALE_DAYS, limit],
  );
  return result.rows;
}

/** One pass: sends the due reminders and remembers when. Returns how many went out. */
export async function runStaleReminders(deps: { db: Pick<Pool, 'query'>; mailer: Mailer; log: FastifyBaseLogger; appOrigin: string; now?: Date }): Promise<number> {
  const now = deps.now ?? new Date();
  if (!deps.mailer.enabled) return 0;
  const hour = localHour(now);
  if (hour < SEND_FROM_HOUR || hour >= SEND_UNTIL_HOUR) return 0;
  let sent = 0;
  for (const recipient of await findStaleReminderRecipients(deps.db, now)) {
    try {
      await deps.mailer.send(staleReminderEmail(recipient, deps.appOrigin));
    } catch (error) {
      // Not marked as sent: the next pass tries again. The message is not logged, it can contain the address.
      deps.log.error({ errorClass: error instanceof Error ? error.constructor.name : 'UnknownError' }, 'Reminder e-mail failed');
      continue;
    }
    await deps.db.query('UPDATE user_settings SET stale_reminder_sent_at = $2 WHERE user_id = $1', [recipient.userId, now.toISOString()]);
    sent += 1;
  }
  return sent;
}

/** Runs the reminders every hour until the returned function is called. */
export function startReminderJob(deps: { db: Pick<Pool, 'query'>; mailer: Mailer; log: FastifyBaseLogger; appOrigin: string }): () => void {
  if (!deps.mailer.enabled) return () => {};
  const run = () => { runStaleReminders(deps).catch((error: unknown) => deps.log.error({ errorClass: error instanceof Error ? error.constructor.name : 'UnknownError' }, 'Reminder job failed')); };
  const first = setTimeout(run, 2 * 60_000);
  const timer = setInterval(run, TICK_MS);
  first.unref();
  timer.unref();
  return () => { clearTimeout(first); clearInterval(timer); };
}

