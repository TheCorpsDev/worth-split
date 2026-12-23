import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';
import type { Mailer, MailMessage } from './mailer.js';
import { greeting, message, type Recipient } from './passwordLinks.js';
import { dueDateFor, isActiveInMonth, type PlanForPayment } from './plannedSchedule.js';
import { isSendingHours } from './reminders.js';

/** An open expense is announced when it falls due within this many days (today included). */
export const DUE_WINDOW_DAYS = 3;
const MAX_USERS_PER_RUN = 50;

export type DueExpense = { plannedExpenseId: string; name: string; month: string; scheduledDate: string };

/** Today's date in Italy as YYYY-MM-DD: the calendar the user lives in, not the server's. */
export const romeDate = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(date);
const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const dayFormatter = new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

type Row = Omit<PlanForPayment, 'archivedAt' | 'amountCents' | 'bucketId'> & { occurrenceDueDate: string | null };

/**
 * Open expenses of one user that fall due from today to DUE_WINDOW_DAYS from now,
 * and have not been mentioned in an e-mail yet. Excluded-from-total expenses and
 * those already covered by payments are left out, like in the app.
 */
export async function findDueExpenses(db: Pick<Pool, 'query'>, userId: string, now: Date): Promise<DueExpense[]> {
  const today = romeDate(now);
  const last = addDays(today, DUE_WINDOW_DAYS);
  const firstMonth = today.slice(0, 7);
  const months = [...new Set([firstMonth, last.slice(0, 7)])];
  const found: DueExpense[] = [];
  for (const month of months) {
    const result = await db.query<Row>(
      `SELECT p.id, p.name, p.frequency, p.due_rule AS "dueRule", p.due_day AS "dueDay",
              to_char(p.due_date, 'YYYY-MM-DD') AS "dueDate", to_char(p.start_month, 'YYYY-MM') AS "startMonth",
              p.duration_months AS "durationMonths", to_char(o.due_date, 'YYYY-MM-DD') AS "occurrenceDueDate"
         FROM planned_expenses p
         LEFT JOIN planned_expense_occurrences o ON o.planned_expense_id = p.id AND o.user_id = p.user_id AND o.period = $2::date
         LEFT JOIN planned_expense_payments pp ON pp.occurrence_id = o.id AND pp.user_id = p.user_id
         LEFT JOIN LATERAL (
           SELECT included_in_estimated_total FROM planned_expense_estimated_total_visibility
            WHERE planned_expense_id = p.id AND user_id = p.user_id AND effective_month <= $2::date
            ORDER BY effective_month DESC LIMIT 1
         ) v ON TRUE
        WHERE p.user_id = $1 AND p.archived_at IS NULL
          AND COALESCE(o.status, 'open') = 'open'
          AND COALESCE(v.included_in_estimated_total, true)
          AND NOT EXISTS (SELECT 1 FROM planned_expense_due_notices n WHERE n.planned_expense_id = p.id AND n.period = $2::date)
        GROUP BY p.id, o.id
       HAVING COALESCE(o.amount_cents, p.amount_cents) - COALESCE(SUM(pp.amount_cents), 0) > 0
        ORDER BY p.name, p.id`,
      [userId, `${month}-01`],
    );
    for (const row of result.rows) {
      if (!isActiveInMonth(row, month)) continue;
      const scheduledDate = row.occurrenceDueDate ?? dueDateFor({ ...row, archivedAt: null, amountCents: '0', bucketId: '' }, month);
      if (scheduledDate >= today && scheduledDate <= last) found.push({ plannedExpenseId: row.id, name: row.name, month, scheduledDate });
    }
  }
  return found.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate) || a.name.localeCompare(b.name, 'it'));
}

/** Names and days, never amounts. */
export const plannedDueEmail = (recipient: Recipient, expenses: DueExpense[], appOrigin: string, now: Date): MailMessage => {
  const today = romeDate(now);
  const when = (day: string) => day === today ? 'oggi' : dayFormatter.format(new Date(`${day}T00:00:00Z`));
  const many = expenses.length > 1;
  return message(
    'planned_due',
    recipient.email,
    many ? `${expenses.length} spese in scadenza` : 'Una spesa in scadenza',
    [
      greeting(recipient),
      many ? 'Queste spese previste scadono nei prossimi giorni e risultano ancora da pagare:' : 'Questa spesa prevista scade nei prossimi giorni e risulta ancora da pagare:',
      ...expenses.map((expense) => `• ${expense.name} — ${when(expense.scheduledDate)}`),
    ],
    { label: 'Apri Worth Split', url: appOrigin.replace(/\/+$/, '') },
    'Ricevi questa email perché hai attivato gli avvisi sulle scadenze. Puoi disattivarli da Impostazioni → Notifiche.',
    { fallbackLink: false },
  );
};

/** One pass: one e-mail per user with something due, then the expenses are marked as announced. */
export async function runPlannedDueReminders(deps: { db: Pick<Pool, 'query'>; mailer: Mailer; log: FastifyBaseLogger; appOrigin: string; now?: Date }): Promise<number> {
  const now = deps.now ?? new Date();
  if (!deps.mailer.enabled || !isSendingHours(now)) return 0;
  const users = await deps.db.query<Recipient & { userId: string }>(
    `SELECT u.id AS "userId", u.email, u.first_name AS "firstName"
       FROM users u JOIN user_settings s ON s.user_id = u.id
      WHERE s.notify_planned_due AND u.is_active AND NOT u.must_change_password
      ORDER BY u.id LIMIT $1`,
    [MAX_USERS_PER_RUN],
  );
  let sent = 0;
  for (const user of users.rows) {
    const expenses = await findDueExpenses(deps.db, user.userId, now);
    if (!expenses.length) continue;
    try {
      await deps.mailer.send(plannedDueEmail(user, expenses, deps.appOrigin, now));
    } catch (error) {
      // Not marked: the next pass tries again. The message is not logged, it can contain the address.
      deps.log.error({ errorClass: error instanceof Error ? error.constructor.name : 'UnknownError' }, 'Due-date e-mail failed');
      continue;
    }
    for (const expense of expenses) {
      await deps.db.query(
        `INSERT INTO planned_expense_due_notices (planned_expense_id, user_id, period) VALUES ($1, $2, $3::date) ON CONFLICT DO NOTHING`,
        [expense.plannedExpenseId, user.userId, `${expense.month}-01`],
      );
    }
    sent += 1;
  }
  return sent;
}

