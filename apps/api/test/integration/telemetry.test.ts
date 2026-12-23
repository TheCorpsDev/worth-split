import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TelemetryDataset, TelemetryFields } from '../../src/observability/telemetry.js';

// Same rules as database.test.ts: only against a disposable database.
const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('system telemetry', () => {
  let pool: pg.Pool;
  const events: (TelemetryFields & { dataset: TelemetryDataset })[] = [];
  const telemetry = { record: (dataset: TelemetryDataset, fields: TelemetryFields) => { events.push({ dataset, ...fields }); } };

  beforeAll(async () => {
    Object.assign(process.env, { DATABASE_URL: databaseUrl, SESSION_SECRET: 'i'.repeat(32), APP_ORIGIN: 'http://localhost:5173', NODE_ENV: 'test', OPERATION_LOG_ENABLED: 'false' });
    ({ pool } = await import('../../src/db/pool.js'));
    await (await import('../../src/db/migrate.js')).migrate();
  });
  afterAll(async () => { await pool?.end(); });

  it('photographs the database and counts only what happened since the last time', async () => {
    const { systemSnapshot } = await import('../../src/observability/systemSnapshot.js');
    const take = systemSnapshot({ db: pool, telemetry, version: 'abc1234' });
    await take();
    await take();
    const [first, second] = events.filter((event) => event.operation === 'system.snapshot');
    expect(first).toMatchObject({ dataset: 'system', app_version: 'abc1234', db_transactions: null, db_deadlocks: null, db_pool_waiting: 0 });
    expect(first!.db_size_bytes).toBeGreaterThan(1_000_000);
    expect(first!.db_connections).toBeGreaterThan(0);
    expect(first!.host_disk_free_pct).toBeGreaterThan(0);
    expect(second!.db_transactions).toBeGreaterThanOrEqual(0);
    expect(second!.db_transactions).toBeLessThan(1_000);
  });

  it('measures the queries without changing their answers or errors', async () => {
    const { drainSlowQueries } = await import('../../src/db/slowQueries.js');
    drainSlowQueries();
    expect((await pool.query('SELECT $1::text AS value', [randomUUID()])).rows).toHaveLength(1);
    await expect(pool.query('SELECT * FROM tabella_che_non_esiste')).rejects.toMatchObject({ code: '42P01' });
    const client = await pool.connect();
    await expect(client.query('SELECT 1/0')).rejects.toMatchObject({ code: '22012' });
    await client.query('SELECT pg_sleep(0.6) FROM schema_migrations LIMIT 1');
    client.release();
    await pool.query('SELECT pg_sleep(0.6)');
    expect(drainSlowQueries().map((query) => query.statement).sort()).toEqual(['select', 'select.schema_migrations']);
  });
});
