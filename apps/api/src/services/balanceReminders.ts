import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { Mailer, MailMessage } from './mailer.js';
import { greeting, message, type Recipient } from './passwordLinks.js';
import { romeDate } from './plannedDueReminders.js';
import { isSendingHours } from './reminders.js';

/** Allowed calendars, in months. */
export const REMINDER_MONTHS = [1, 2, 3, 6, 12] as const;
const MAX_MAILS_PER_RUN = 50;

const calendarDay = z.string().regex(/^(20|21)\d{2}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, 'Invalid date');

/** Calendar of a bucket: `startOn` is the first reminder, then every `everyMonths`. Absent keeps it, null removes it. */
export const updateReminderInput = z.object({
  everyMonths: z.literal(REMINDER_MONTHS),
  startOn: calendarDay,
}).nullish();

/** The k-th occurrence, always counted from the start: 31 January + 3 months is 30 April, + 6 is 31 July. */
export function occurrence(startOn: string, everyMonths: number, k: number): string {
  const [year, month, day] = startOn.split('-').map(Number) as [number, number, number];
  const index = year * 12 + (month - 1) + k * everyMonths;
  const targetYear = Math.floor(index / 12);
  const targetMonth = index % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, targetMonth, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

/** Latest occurrence up to today (null before the first one) and the one after it. */
export function occurrencesAround(startOn: string, everyMonths: number, today: string): { current: string | null; next: string } {
  if (startOn > today) return { current: null, next: startOn };
  const monthIndex = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7));
  let k = Math.floor((monthIndex(today) - monthIndex(startOn)) / everyMonths);
  // In the month of an occurrence its day may still be ahead.
  if (occurrence(startOn, everyMonths, k) > today) k -= 1;
  return { current: occurrence(startOn, everyMonths, k), next: occurrence(startOn, everyMonths, k + 1) };
}

/** Columns read from `buckets`; dates are YYYY-MM-DD in the Italian calendar. */
export type ReminderColumns = { reminderMonths: number | null; reminderStartOn: string | null; balanceConfirmedOn: string | null };
export type UpdateReminder = { everyMonths: number; nextOn: string; /** The occurrence still waiting for an update, if any. */ dueOn: string | null };

/** A bucket is due when its balance has not been corrected or confirmed since the latest occurrence. */
export function reminderState(row: { [K in keyof ReminderColumns]?: ReminderColumns[K] | undefined }, today: string): UpdateReminder | null {
  if (!row.reminderMonths || !row.reminderStartOn) return null;
  const { current, next } = occurrencesAround(row.reminderStartOn, row.reminderMonths, today);
  const due = current !== null && (!row.balanceConfirmedOn || row.balanceConfirmedOn < current);
  return { everyMonths: row.reminderMonths, nextOn: next, dueOn: due ? current : null };
}

/** Replaces the raw columns of a bucket row with the `updateReminder` the client reads. */
export function withReminder<T extends Partial<ReminderColumns>>(row: T, today: string): Omit<T, keyof ReminderColumns> & { updateReminder: UpdateReminder | null } {
  const { reminderMonths, reminderStartOn, balanceConfirmedOn, ...rest } = row;
  return { ...rest, updateReminder: reminderState({ reminderMonths, reminderStartOn, balanceConfirmedOn }, today) };
}

/** Bucket names only, never amounts. */
export const balanceReminderEmail = (recipient: Recipient, names: string[], appOrigin: string): MailMessage => {
  const many = names.length > 1;
  return message(
    'balance_reminder',
    recipient.email,
    many ? `${names.length} bucket da aggiornare` : `È ora di aggiornare ${names[0]}`,
    [
      greeting(recipient),
      many ? 'È il momento di controllare il saldo di questi bucket:' : 'È il momento di controllare il saldo di questo bucket:',
      ...names.map((name) => `• ${name}`),
      'Se è cambiato, correggilo nell’app; se è già giusto, confermalo con un tocco.',
    ],
    { label: 'Apri Worth Split', url: appOrigin.replace(/\/+$/, '') },
    'Ricevi questa email perché hai impostato un promemoria sul bucket. Puoi toglierlo dal bucket o spegnere queste email da Impostazioni → Notifiche.',
    { fallbackLink: false },
  );
};

type DueRow = Recipient & ReminderColumns & { userId: string; bucketId: string; name: string; notifiedOn: string | null };
export type DueBuckets = Recipient & { userId: string; buckets: { id: string; name: string; dueOn: string }[] };

/** Users with at least one bucket due whose latest occurrence has not been announced yet. */
export async function findDueBuckets(db: Pick<Pool, 'query'>, now: Date): Promise<DueBuckets[]> {
  const today = romeDate(now);
  const result = await db.query<DueRow>(
    `SELECT u.id AS "userId", u.email, u.first_name AS "firstName", b.id AS "bucketId", b.name,
            b.update_reminder_months AS "reminderMonths",
            to_char(b.update_reminder_start_on, 'YYYY-MM-DD') AS "reminderStartOn",
            to_char(b.balance_confirmed_at AT TIME ZONE 'Europe/Rome', 'YYYY-MM-DD') AS "balanceConfirmedOn",
            to_char(b.update_reminder_notified_on, 'YYYY-MM-DD') AS "notifiedOn"
       FROM buckets b JOIN users u ON u.id = b.user_id LEFT JOIN user_settings s ON s.user_id = u.id
      WHERE b.archived_at IS NULL AND b.update_reminder_start_on <= $1::date
        AND COALESCE(s.notify_balance_reminder, true) AND u.is_active AND NOT u.must_change_password
      ORDER BY u.id, b.sort_order, b.id`,
    [today],
  );
  const users = new Map<string, DueBuckets>();
  for (const row of result.rows) {
    const dueOn = reminderState(row, today)?.dueOn;
    if (!dueOn || (row.notifiedOn && row.notifiedOn >= dueOn)) continue;
    const user = users.get(row.userId) ?? { userId: row.userId, email: row.email, firstName: row.firstName, buckets: [] };
    user.buckets.push({ id: row.bucketId, name: row.name, dueOn });
    users.set(row.userId, user);
  }
  return [...users.values()];
}

/** One pass: one e-mail per user, one announcement per occurrence. Returns how many e-mails went out. */
export async function runBalanceReminders(deps: { db: Pick<Pool, 'query'>; mailer: Mailer; log: FastifyBaseLogger; appOrigin: string; now?: Date }): Promise<number> {
  const now = deps.now ?? new Date();
  if (!deps.mailer.enabled || !isSendingHours(now)) return 0;
  let sent = 0;
  for (const user of (await findDueBuckets(deps.db, now)).slice(0, MAX_MAILS_PER_RUN)) {
    try {
      await deps.mailer.send(balanceReminderEmail(user, user.buckets.map((bucket) => bucket.name), deps.appOrigin));
    } catch (error) {
      // Not marked: the next pass tries again. The message is not logged, it can contain the address.
      deps.log.error({ errorClass: error instanceof Error ? error.constructor.name : 'UnknownError' }, 'Balance reminder e-mail failed');
      continue;
    }
    for (const bucket of user.buckets) {
      await deps.db.query('UPDATE buckets SET update_reminder_notified_on = $3::date WHERE id = $1 AND user_id = $2', [bucket.id, user.userId, bucket.dueOn]);
    }
    sent += 1;
  }
  return sent;
}
