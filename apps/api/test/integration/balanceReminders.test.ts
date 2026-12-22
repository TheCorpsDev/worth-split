import { createHash, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Same rules as database.test.ts: only against a disposable database.
const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('balance reminders against a real PostgreSQL', () => {
  let app: FastifyInstance;
  let pool: pg.Pool;
  let service: typeof import('../../src/services/balanceReminders.js');
  const base = { description: null, type: 'pension', icon: '🏖️', color: '#46B7A7', monthlyTargetCents: null };

  beforeAll(async () => {
    Object.assign(process.env, { DATABASE_URL: databaseUrl, SESSION_SECRET: 'i'.repeat(32), APP_ORIGIN: 'http://localhost:5173', NODE_ENV: 'test', OPERATION_LOG_ENABLED: 'false' });
    ({ pool } = await import('../../src/db/pool.js'));
    await (await import('../../src/db/migrate.js')).migrate();
    service = await import('../../src/services/balanceReminders.js');
    const { loadConfig } = await import('../../src/config.js');
    const { buildApp } = await import('../../src/app.js');
    app = await buildApp(loadConfig());
  });
  afterAll(async () => { await app?.close(); await pool?.end(); });

  /** An account without saved settings: the reminders must work anyway. */
  async function account() {
    const id = (await pool.query<{ id: string }>(`INSERT INTO users(email,password_hash) VALUES($1,'x') RETURNING id`, [`rem-${randomUUID()}@example.it`])).rows[0]!.id;
    const token = randomUUID();
    await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 day')`, [id, createHash('sha256').update(token).digest('hex')]);
    return { id, cookies: { worth_session: token } };
  }
  type Account = Awaited<ReturnType<typeof account>>;
  const call = (owner: Account, method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, payload?: object) => app.inject({ method, url, cookies: owner.cookies, ...(payload && { payload }) });
  async function bucket(owner: Account, name: string, extra: object = {}) {
    const response = await call(owner, 'POST', '/api/buckets', { ...base, name, ...extra });
    expect(response.statusCode).toBe(201);
    return response.json().id as string;
  }
  const reminder = async (owner: Account, id: string) => (await call(owner, 'GET', '/api/dashboard')).json().buckets.find((item: { id: string }) => item.id === id).updateReminder;
  // A start in the past, so an occurrence is already waiting whatever today is.
  const waiting = { everyMonths: 3, startOn: '2026-01-10' };

  it('stores a pension fund with its calendar, and keeps it when a client does not send it', async () => {
    const owner = await account();
    const id = await bucket(owner, 'Fondo Cometa', { institution: 'Cometa', productType: 'pension_fund', updateReminder: waiting });
    expect(await reminder(owner, id)).toMatchObject({ everyMonths: 3, dueOn: expect.any(String), nextOn: expect.any(String) });
    expect((await call(owner, 'PATCH', `/api/buckets/${id}`, { ...base, name: 'Cometa' })).statusCode).toBe(204);
    expect(await reminder(owner, id)).toMatchObject({ everyMonths: 3 });
    expect((await call(owner, 'GET', '/api/buckets')).json().buckets[0]).toMatchObject({ productType: 'pension_fund', updateReminder: { everyMonths: 3 } });
    expect((await call(owner, 'PATCH', `/api/buckets/${id}`, { ...base, name: 'Cometa', updateReminder: null })).statusCode).toBe(204);
    expect(await reminder(owner, id)).toBeNull();
    expect((await call(owner, 'PATCH', `/api/buckets/${id}`, { ...base, name: 'Cometa', updateReminder: { everyMonths: 4, startOn: '2026-01-10' } })).statusCode).toBe(400);
  });

  it('is answered by a correction or a confirmation, not by transfers or planned payments', async () => {
    const owner = await account();
    const corrected = await bucket(owner, 'Corretto', { updateReminder: waiting });
    const confirmed = await bucket(owner, 'Confermato', { updateReminder: waiting });
    await pool.query('UPDATE buckets SET balance_cents=50000 WHERE user_id=$1', [owner.id]);

    expect((await call(owner, 'POST', '/api/transfers', { fromBucketId: corrected, toBucketId: confirmed, amountCents: '1000', idempotencyKey: randomUUID() })).statusCode).toBe(201);
    const today = (await import('../../src/services/plannedDueReminders.js')).romeDate(new Date());
    const plan = await call(owner, 'POST', '/api/planned-expenses', { name: 'Quota', bucketId: corrected, amountCents: '500', amountMode: 'fixed', frequency: 'monthly', startMonth: today.slice(0, 7) });
    expect(plan.statusCode).toBe(201);
    const payment = await call(owner, 'POST', `/api/planned-expenses/${plan.json().id}/payments`, { month: today.slice(0, 7), amountCents: '500', complete: true, idempotencyKey: randomUUID() });
    expect(payment.statusCode).toBe(201);
    expect((await reminder(owner, corrected)).dueOn).not.toBeNull();
    expect((await reminder(owner, confirmed)).dueOn).not.toBeNull();

    const before = (await pool.query('SELECT count(*)::int AS n FROM operations WHERE user_id=$1', [owner.id])).rows[0].n;
    expect((await call(owner, 'POST', `/api/buckets/${confirmed}/confirm-balance`)).statusCode).toBe(204);
    expect((await pool.query('SELECT count(*)::int AS n FROM operations WHERE user_id=$1', [owner.id])).rows[0].n).toBe(before);
    expect((await call(owner, 'POST', `/api/buckets/${corrected}/adjust`, { mode: 'set', amountCents: '60000', idempotencyKey: randomUUID() })).statusCode).toBe(201);
    expect((await reminder(owner, corrected)).dueOn).toBeNull();
    expect((await reminder(owner, confirmed)).dueOn).toBeNull();
  });

  it('is answered by a bank check only when the balances match, and never by another user', async () => {
    const owner = await account();
    const other = await account();
    const id = await bucket(owner, 'Cometa', { institution: 'Cometa', updateReminder: waiting });
    await pool.query('UPDATE buckets SET balance_cents=50000 WHERE id=$1', [id]);
    expect((await call(other, 'POST', `/api/buckets/${id}/confirm-balance`)).statusCode).toBe(404);
    expect((await call(owner, 'PUT', '/api/institutions/check', { institution: 'Cometa', actualBalanceCents: '51000' })).statusCode).toBe(204);
    expect((await reminder(owner, id)).dueOn).not.toBeNull();
    expect((await call(owner, 'PUT', '/api/institutions/check', { institution: 'Cometa', actualBalanceCents: '50000' })).statusCode).toBe(204);
    expect((await reminder(owner, id)).dueOn).toBeNull();
  });

  it('announces every occurrence once, unless the e-mails are muted', async () => {
    const owner = await account();
    const muted = await account();
    const id = await bucket(owner, 'Fondo Cometa', { updateReminder: { everyMonths: 3, startOn: '2026-10-10' } });
    await bucket(muted, 'Silenzioso', { updateReminder: { everyMonths: 3, startOn: '2026-10-10' } });
    await pool.query('INSERT INTO user_settings(user_id,notify_balance_reminder) VALUES($1,false)', [muted.id]);
    const names = async (user: Account, day: string) => (await service.findDueBuckets(pool, new Date(`${day}T10:00:00Z`))).find((item) => item.userId === user.id)?.buckets.map((item) => item.name) ?? [];
    expect(await names(owner, '2026-10-09')).toEqual([]);
    expect(await names(owner, '2026-10-10')).toEqual(['Fondo Cometa']);
    expect(await names(muted, '2026-10-10')).toEqual([]);

    await pool.query(`UPDATE buckets SET update_reminder_notified_on='2026-10-10' WHERE id=$1`, [id]);
    expect(await names(owner, '2026-12-22')).toEqual([]);
    // The next quarter is announced again, even though the first one was never answered.
    expect(await names(owner, '2027-01-10')).toEqual(['Fondo Cometa']);
    // Saving the bucket with the same calendar does not repeat the e-mail; a new calendar does.
    await call(owner, 'PATCH', `/api/buckets/${id}`, { ...base, name: 'Fondo Cometa', updateReminder: { everyMonths: 3, startOn: '2026-10-10' } });
    expect(await names(owner, '2026-12-22')).toEqual([]);
    await call(owner, 'PATCH', `/api/buckets/${id}`, { ...base, name: 'Fondo Cometa', updateReminder: { everyMonths: 1, startOn: '2026-10-10' } });
    expect(await names(owner, '2026-12-22')).toEqual(['Fondo Cometa']);
  });
});
