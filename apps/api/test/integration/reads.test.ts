import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { romeDate } from '../../src/services/plannedDueReminders.js';
import { readDashboard } from '../../src/services/reads/dashboard.js';
import { readHoldings } from '../../src/services/reads/holdings.js';
import { readInstitutions } from '../../src/services/reads/institutions.js';
import { listMovements, movementYears } from '../../src/services/reads/movements.js';
import { readEndedPlans, readPlannedMonth } from '../../src/services/reads/planned.js';
import { readTemplates } from '../../src/services/reads/templates.js';
import { readTrends } from '../../src/services/reads/trends.js';
import { newAccount, richAccount, thisMonth } from './richAccount.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

describe.skipIf(!databaseUrl)('shared reads against a real PostgreSQL', () => {
  let app: FastifyInstance;
  let pool: pg.Pool;
  let account: Awaited<ReturnType<typeof richAccount>>;

  beforeAll(async () => {
    Object.assign(process.env, { DATABASE_URL: databaseUrl, SESSION_SECRET: 'i'.repeat(32), APP_ORIGIN: 'http://localhost:5173', NODE_ENV: 'test', OPERATION_LOG_ENABLED: 'false' });
    vi.stubGlobal('fetch', async () => { throw new Error('no network in tests'); });
    ({ pool } = await import('../../src/db/pool.js'));
    await (await import('../../src/db/migrate.js')).migrate();
    const { buildApp } = await import('../../src/app.js');
    const { loadConfig } = await import('../../src/config.js');
    app = await buildApp(loadConfig(), { logger: false });
    account = await richAccount(app, pool);
  }, 60_000);
  afterAll(async () => { await app?.close(); await pool?.end(); });

  /** Every read on one client, in a transaction where PostgreSQL refuses any write. */
  async function readEverything(userId: string) {
    const client = await pool.connect();
    const month = thisMonth();
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      return plain({
        dashboard: await readDashboard(client, userId, romeDate(new Date())),
        movements: { ...await listMovements(client, userId, { limit: 100, offset: 0 }), availableYears: await movementYears(client, userId) },
        planned: { expenses: await readPlannedMonth(client, userId, month), endedExpenses: await readEndedPlans(client, userId, month) },
        trends: { months: await readTrends(client, userId) },
        institutions: { institutions: await readInstitutions(client, userId) },
        templates: { templates: await readTemplates(client, userId) },
        holdings: { holdings: await readHoldings(client, userId, account.buckets.ETF!) },
      });
    } finally { await client.query('ROLLBACK'); client.release(); }
  }

  it('gives what the routes answer, before and after the finished plans are archived', async () => {
    const before = await readEverything(account.id);
    // Over since two months and still waiting to be archived: not among the expenses of this month.
    expect(before.planned.endedExpenses).toContainEqual(expect.objectContaining({ name: 'Vecchia rata', endedReason: 'expired' }));
    const get = async (url: string) => (await account.send('GET', url)).json();
    const planned = await get(`/api/planned-expenses?month=${thisMonth()}`);
    expect(before.planned.expenses).toEqual(planned.expenses);
    expect(before.planned.expenses.map((expense: { name: string }) => expense.name)).not.toContain('Vecchia rata');

    expect(await readEverything(account.id)).toEqual({
      planned,
      dashboard: await get('/api/dashboard'),
      movements: await get('/api/operations?limit=100'),
      trends: await get('/api/trends'),
      institutions: await get('/api/institutions'),
      templates: await get('/api/templates'),
      holdings: await get(`/api/buckets/${account.buckets.ETF}/holdings`),
    });
  });

  it('shows nothing of another account', async () => {
    const other = await newAccount(app, pool);
    const { trends, ...rest } = await readEverything(other.id);
    expect(trends.months.every((month: { totalCents: string; buckets: unknown[] }) => month.totalCents === '0' && month.buckets.length === 0)).toBe(true);
    expect(rest).toEqual({
      dashboard: { totalCents: '0', monthlyChangeCents: '0', buckets: [] },
      movements: { operations: [], hasMore: false, availableYears: [] },
      planned: { expenses: [], endedExpenses: [] },
      institutions: { institutions: [] },
      templates: { templates: [] },
      holdings: { holdings: [] },
    });
  });
});
