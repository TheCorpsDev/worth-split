import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Come database.test.ts: solo su un database usa e getta.
const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('connections closed by a real PostgreSQL', () => {
  let pool: pg.Pool;
  const warn = vi.fn();

  beforeAll(async () => {
    Object.assign(process.env, { DATABASE_URL: databaseUrl, SESSION_SECRET: 'i'.repeat(32), APP_ORIGIN: 'http://localhost:5173', NODE_ENV: 'test' });
    ({ pool } = await import('../../src/db/pool.js'));
    (await import('../../src/db/connectionLoss.js')).surviveConnectionLoss(pool, { warn });
  });
  afterAll(async () => { await pool?.end(); });

  it('fails only the open transaction and answers the next query', async () => {
    const pidOf = async (client: pg.PoolClient) => (await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
    const [busy, idle] = [await pool.connect(), await pool.connect()];
    const pids = [await pidOf(busy), await pidOf(idle)];
    idle.release();
    await busy.query('BEGIN');

    const admin = new pg.Client({ connectionString: databaseUrl });
    await admin.connect();
    await admin.query('SELECT pg_terminate_backend(pid) FROM unnest($1::int[]) AS pid', [pids]);
    await admin.end();
    await vi.waitFor(() => expect(warn.mock.calls.length).toBeGreaterThanOrEqual(2));

    await expect(busy.query('COMMIT')).rejects.toThrow();
    busy.release();
    const next = await pool.connect();
    expect(pids).not.toContain(await pidOf(next));
    next.release();
  });
});
