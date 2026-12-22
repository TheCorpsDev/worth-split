import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Same rules as database.test.ts: only against a disposable database.
const databaseUrl = process.env.TEST_DATABASE_URL;
const day = 24 * 60 * 60_000;

describe.skipIf(!databaseUrl)('stale reminders against a real PostgreSQL', () => {
  let pool: pg.Pool;
  let reminders: typeof import('../../src/services/reminders.js');
  const now = new Date('2026-12-21T09:30:00.000Z');
  const ago = (days: number) => new Date(now.getTime() - days * day).toISOString();

  async function user(options: { on?: boolean; createdDaysAgo?: number; sentDaysAgo?: number; temporaryPassword?: boolean; active?: boolean } = {}) {
    const id = (await pool.query<{ id: string }>(
      `INSERT INTO users(email,password_hash,created_at,must_change_password,is_active) VALUES($1,'x',$2,$3,$4) RETURNING id`,
      [`rem-${randomUUID()}@example.it`, ago(options.createdDaysAgo ?? 60), options.temporaryPassword ?? false, options.active ?? true],
    )).rows[0]!.id;
    await pool.query('INSERT INTO user_settings(user_id,notify_stale_reminder,stale_reminder_sent_at) VALUES($1,$2,$3)', [id, options.on ?? true, options.sentDaysAgo === undefined ? null : ago(options.sentDaysAgo)]);
    return id;
  }
  const movement = (userId: string, days: number) => pool.query(`INSERT INTO operations(user_id,kind,occurred_at) VALUES($1,'adjustment',$2)`, [userId, ago(days)]);
  const bankCheck = (userId: string, days: number) => pool.query('INSERT INTO institution_checks(user_id,institution,actual_balance_cents,checked_at) VALUES($1,$2,0,$3)', [userId, 'Fineco', ago(days)]);
  const due = async () => new Set((await reminders.findStaleReminderRecipients(pool, now, 1000)).map((row) => row.userId));

  beforeAll(async () => {
    Object.assign(process.env, { DATABASE_URL: databaseUrl, SESSION_SECRET: 'i'.repeat(32), APP_ORIGIN: 'http://localhost:5173', NODE_ENV: 'test', OPERATION_LOG_ENABLED: 'false' });
    ({ pool } = await import('../../src/db/pool.js'));
    await (await import('../../src/db/migrate.js')).migrate();
    reminders = await import('../../src/services/reminders.js');
  });
  afterAll(async () => { await pool?.end(); });

  it('picks users idle for 7 days and leaves out those with recent activity', async () => {
    const idle = await user();
    const movedRecently = await user(); await movement(movedRecently, 2);
    const movedLongAgo = await user(); await movement(movedLongAgo, 10);
    const checkedRecently = await user(); await movement(checkedRecently, 30); await bankCheck(checkedRecently, 3);
    const exactlySeven = await user(); await movement(exactlySeven, 7);
    const sixDays = await user(); await movement(sixDays, 6);
    const result = await due();
    expect(result.has(idle)).toBe(true);
    expect(result.has(movedLongAgo)).toBe(true);
    expect(result.has(exactlySeven)).toBe(true);
    expect(result.has(movedRecently)).toBe(false);
    expect(result.has(checkedRecently)).toBe(false);
    expect(result.has(sixDays)).toBe(false);
  });

  it('respects the switch, new accounts, temporary passwords and disabled accounts', async () => {
    const off = await user({ on: false });
    const brandNew = await user({ createdDaysAgo: 2 });
    const temporary = await user({ temporaryPassword: true });
    const disabled = await user({ active: false });
    const result = await due();
    for (const id of [off, brandNew, temporary, disabled]) expect(result.has(id)).toBe(false);
  });

  it('waits another 7 days after a reminder, and again after new activity', async () => {
    const remindedRecently = await user({ sentDaysAgo: 3 });
    const remindedLongAgo = await user({ sentDaysAgo: 8 });
    const activeAfterReminder = await user({ sentDaysAgo: 20 }); await movement(activeAfterReminder, 4);
    const result = await due();
    expect(result.has(remindedRecently)).toBe(false);
    expect(result.has(remindedLongAgo)).toBe(true);
    expect(result.has(activeAfterReminder)).toBe(false);
  });

  it('sends one e-mail per pass and then stays quiet until 7 more days pass', async () => {
    const id = await user();
    const addresses: string[] = [];
    const mailer = { enabled: true, send: async (message: { to: string }) => { addresses.push(message.to); } };
    const log = { error: () => {} } as never;
    const first = await reminders.runStaleReminders({ db: pool, mailer, log, appOrigin: 'https://app.example.it', now });
    expect(first).toBeGreaterThanOrEqual(1);
    const mine = (await pool.query<{ email: string }>('SELECT email FROM users WHERE id=$1', [id])).rows[0]!.email;
    expect(addresses.filter((address) => address === mine)).toHaveLength(1);
    expect((await due()).has(id)).toBe(false);
    expect((await reminders.findStaleReminderRecipients(pool, new Date(now.getTime() + 7 * day), 1000)).some((row) => row.userId === id)).toBe(true);
  });
});
