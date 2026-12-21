import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Same rules as database.test.ts: only against a disposable database.
const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('due-date reminders against a real PostgreSQL', () => {
  let pool: pg.Pool;
  let due: typeof import('../../src/services/plannedDueReminders.js');
  const monday = new Date('2026-12-21T09:30:00.000Z'); // 21 December, window: 21–24 December
  const newYearsEve = new Date('2026-12-30T09:30:00.000Z'); // window crosses into January: 30 December – 2 January

  async function setup(on = true) {
    const userId = (await pool.query<{ id: string }>(`INSERT INTO users(email,password_hash) VALUES($1,'x') RETURNING id`, [`due-${randomUUID()}@example.it`])).rows[0]!.id;
    await pool.query('INSERT INTO user_settings(user_id,notify_planned_due) VALUES($1,$2)', [userId, on]);
    const bucketId = (await pool.query<{ id: string }>(`INSERT INTO buckets(user_id,name,type,icon,color) VALUES($1,'Conto','spending','wallet','#3B82F6') RETURNING id`, [userId])).rows[0]!.id;
    return { userId, bucketId };
  }
  async function plan(s: { userId: string; bucketId: string }, name: string, options: { day?: number; rule?: string; frequency?: string; date?: string; start?: string; amountMode?: string; archived?: boolean } = {}) {
    const frequency = options.frequency ?? 'monthly';
    const rule = options.rule ?? 'exact';
    return (await pool.query<{ id: string }>(
      `INSERT INTO planned_expenses(user_id,bucket_id,name,amount_cents,amount_mode,frequency,due_rule,due_day,due_date,start_month,archived_at)
       VALUES($1,$2,$3,10000,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [s.userId, s.bucketId, name, options.amountMode ?? 'fixed', frequency, rule, frequency === 'monthly' && rule === 'exact' ? options.day ?? 1 : null, frequency === 'once' ? options.date ?? null : null, options.start ?? '2026-01-01', options.archived ? new Date() : null],
    )).rows[0]!.id;
  }
  const names = async (s: { userId: string }, now = monday) => (await due.findDueExpenses(pool, s.userId, now)).map((item) => item.name);

  beforeAll(async () => {
    Object.assign(process.env, { DATABASE_URL: databaseUrl, SESSION_SECRET: 'i'.repeat(32), APP_ORIGIN: 'http://localhost:5173', NODE_ENV: 'test', OPERATION_LOG_ENABLED: 'false' });
    ({ pool } = await import('../../src/db/pool.js'));
    await (await import('../../src/db/migrate.js')).migrate();
    due = await import('../../src/services/plannedDueReminders.js');
  });
  afterAll(async () => { await pool?.end(); });

  it('finds open expenses falling due from today to three days ahead, in date order', async () => {
    const s = await setup();
    await plan(s, 'Giovedì', { day: 24 });
    await plan(s, 'Oggi', { day: 21 });
    await plan(s, 'Una tantum', { frequency: 'once', rule: 'exact', date: '2026-12-22', start: '2026-12-01' });
    await plan(s, 'Troppo presto', { day: 25 });
    await plan(s, 'Già scaduta', { day: 20 });
    await plan(s, 'Fine mese', { rule: 'end' });
    expect(await names(s)).toEqual(['Oggi', 'Una tantum', 'Giovedì']);
  });

  it('looks into the next month when the window crosses the end of the year', async () => {
    const s = await setup();
    await plan(s, 'Capodanno', { day: 2 });
    await plan(s, 'Ultimo giorno', { rule: 'end' });
    await plan(s, 'Dopo la finestra', { day: 3 });
    const found = await due.findDueExpenses(pool, s.userId, newYearsEve);
    expect(found.map((item) => [item.name, item.scheduledDate])).toEqual([['Ultimo giorno', '2026-12-31'], ['Capodanno', '2027-01-02']]);
  });

  it('leaves out archived, not yet started and excluded expenses', async () => {
    const s = await setup();
    await plan(s, 'Archiviata', { day: 22, archived: true });
    await plan(s, 'Parte a gennaio', { day: 22, start: '2027-01-01' });
    const excluded = await plan(s, 'Esclusa', { day: 22 });
    await pool.query(`INSERT INTO planned_expense_estimated_total_visibility(planned_expense_id,user_id,effective_month,included_in_estimated_total) VALUES($1,$2,'2026-12-01',false)`, [excluded, s.userId]);
    await plan(s, 'Attiva', { day: 22 });
    expect(await names(s)).toEqual(['Attiva']);
  });

  it('leaves out an expense that is already paid or completed, but not a partly paid one', async () => {
    const s = await setup();
    const paid = await plan(s, 'Pagata', { day: 22 });
    const partial = await plan(s, 'Pagata a metà', { day: 22, amountMode: 'estimated' });
    const completed = await plan(s, 'Chiusa', { day: 22, amountMode: 'estimated' });
    for (const [id, status, paidCents] of [[paid, 'open', 10000], [partial, 'open', 4000], [completed, 'completed', 0]] as const) {
      const occurrence = (await pool.query<{ id: string }>(
        `INSERT INTO planned_expense_occurrences(planned_expense_id,user_id,period,amount_cents,due_date,status,completed_at) VALUES($1,$2,'2026-12-01',10000,'2026-12-22',$3,$4) RETURNING id`,
        [id, s.userId, status, status === 'completed' ? new Date() : null],
      )).rows[0]!.id;
      if (paidCents) {
        const operation = (await pool.query<{ id: string }>(`INSERT INTO operations(user_id,kind) VALUES($1,'adjustment') RETURNING id`, [s.userId])).rows[0]!.id;
        await pool.query('INSERT INTO planned_expense_payments(occurrence_id,user_id,operation_id,amount_cents,idempotency_key) VALUES($1,$2,$3,$4,$5)', [occurrence, s.userId, operation, paidCents, randomUUID()]);
      }
    }
    expect(await names(s)).toEqual(['Pagata a metà']);
  });

  it('announces each due date once: sends one e-mail, then nothing, and again for the next month', async () => {
    const s = await setup();
    await plan(s, 'Affitto', { day: 22 });
    const sentTo: string[] = [];
    const mailer = { enabled: true, send: async (message: { to: string; text: string }) => { sentTo.push(message.text); } };
    const deps = { db: pool, mailer, log: { error: () => {} } as never, appOrigin: 'https://app.example.it', now: monday };
    await due.runPlannedDueReminders(deps);
    const mine = sentTo.filter((text) => text.includes('Affitto'));
    expect(mine).toHaveLength(1);
    expect(mine[0]).not.toContain('€');
    expect(await names(s)).toEqual([]);
    await due.runPlannedDueReminders(deps);
    expect(sentTo.filter((text) => text.includes('Affitto'))).toHaveLength(1);
    // The same expense falls due again in January: it is announced again.
    expect(await names(s, new Date('2027-01-21T09:30:00.000Z'))).toEqual(['Affitto']);
  });

  it('does not write to users who switched the notice off, and drops the notice with the expense', async () => {
    const s = await setup(false);
    const id = await plan(s, 'Affitto', { day: 22 });
    const sentTo: string[] = [];
    const mailer = { enabled: true, send: async (message: { to: string }) => { sentTo.push(message.to); } };
    await due.runPlannedDueReminders({ db: pool, mailer, log: { error: () => {} } as never, appOrigin: 'https://a.it', now: monday });
    expect((await pool.query('SELECT 1 FROM planned_expense_due_notices WHERE planned_expense_id=$1', [id])).rowCount).toBe(0);
    await pool.query(`INSERT INTO planned_expense_due_notices(planned_expense_id,user_id,period) VALUES($1,$2,'2026-12-01')`, [id, s.userId]);
    await pool.query('DELETE FROM planned_expenses WHERE id=$1', [id]);
    expect((await pool.query('SELECT 1 FROM planned_expense_due_notices WHERE planned_expense_id=$1', [id])).rowCount).toBe(0);
  });
});
