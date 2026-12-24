import { createHash, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Same rules as database.test.ts: only against a disposable database.
const databaseUrl = process.env.TEST_DATABASE_URL;
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

describe.skipIf(!databaseUrl)('movements CSV against a real PostgreSQL', () => {
  let app: FastifyInstance;
  let pool: pg.Pool;

  async function account() {
    const id = (await pool.query<{ id: string }>(`INSERT INTO users(email,password_hash) VALUES($1,'x') RETURNING id`, [`csv-${randomUUID()}@example.it`])).rows[0]!.id;
    await pool.query('INSERT INTO user_settings(user_id) VALUES($1)', [id]);
    const token = randomUUID();
    await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 day')`, [id, sha256(token)]);
    const bucket = async (name: string) => (await pool.query<{ id: string }>(`INSERT INTO buckets(user_id,name,type,icon,color) VALUES($1,$2,'spending','wallet','#3B82F6') RETURNING id`, [id, name])).rows[0]!.id;
    return { id, bucket, cookies: { worth_session: token } };
  }
  async function movement(userId: string, kind: string, at: string, note: string | null, entries: [string, number, number][]) {
    const operation = (await pool.query<{ id: string }>(`INSERT INTO operations(user_id,kind,note,occurred_at) VALUES($1,$2,$3,$4) RETURNING id`, [userId, kind, note, at])).rows[0]!.id;
    for (const [bucketId, amount, after] of entries) {
      await pool.query('INSERT INTO operation_entries(operation_id,bucket_id,amount_cents,balance_after_cents) VALUES($1,$2,$3,$4)', [operation, bucketId, amount, after]);
    }
  }
  const lines = (body: string) => body.replace(/^\uFEFF/, '').trimEnd().split('\r\n');

  beforeAll(async () => {
    Object.assign(process.env, { DATABASE_URL: databaseUrl, SESSION_SECRET: 'i'.repeat(32), APP_ORIGIN: 'http://localhost:5173', NODE_ENV: 'test', OPERATION_LOG_ENABLED: 'false' });
    ({ pool } = await import('../../src/db/pool.js'));
    await (await import('../../src/db/migrate.js')).migrate();
    const { buildApp } = await import('../../src/app.js');
    const { loadConfig } = await import('../../src/config.js');
    app = await buildApp(loadConfig(), { logger: false });
  });
  afterAll(async () => { await app?.close(); await pool?.end(); });

  it('lists one line per bucket, newest first, in Italian time and format', async () => {
    const user = await account();
    const checking = await user.bucket('Conto');
    const holidays = await user.bucket('Vacanze');
    // 23:30 UTC on 31 December is already 00:30 on 1 January in Italy.
    await movement(user.id, 'adjustment', '2026-12-31T23:30:00Z', 'Stipendio; "extra"', [[checking, 150050, 150050]]);
    await movement(user.id, 'transfer', '2026-07-01T10:15:00Z', null, [[checking, -50000, 100050], [holidays, 50000, 50000]]);
    const response = await app.inject({ method: 'POST', url: '/api/operations/export', cookies: user.cookies, payload: {} });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/csv');
    expect(lines(response.body)).toEqual([
      'Data;Ora;Tipo;Bucket;Importo;Saldo dopo;Nota',
      '01/01/2027;00:30;Rettifica;Conto;1500,50;1500,50;"Stipendio; ""extra"""',
      '01/07/2026;12:15;Trasferimento;Conto;-500,00;1000,50;',
      '01/07/2026;12:15;Trasferimento;Vacanze;500,00;500,00;',
    ]);
  });

  it('applies the history filters: year, month, kind, text, and only the chosen bucket', async () => {
    const user = await account();
    const checking = await user.bucket('Conto');
    const holidays = await user.bucket('Vacanze');
    await movement(user.id, 'adjustment', '2026-03-10T09:00:00Z', 'Regalo', [[checking, 1000, 1000]]);
    await movement(user.id, 'transfer', '2026-03-20T09:00:00Z', null, [[checking, -400, 600], [holidays, 400, 400]]);
    await movement(user.id, 'adjustment', '2025-03-05T09:00:00Z', 'Vecchio', [[checking, 700, 700]]);
    const get = async (query: string) => lines((await app.inject({ method: 'POST', url: '/api/operations/export', cookies: user.cookies, payload: Object.fromEntries(new URLSearchParams(query)) })).body).slice(1);
    expect(await get('year=2026')).toHaveLength(3);
    expect(await get('year=2026&month=3&kind=transfer')).toHaveLength(2);
    expect(await get('month=3')).toHaveLength(4);
    expect(await get('q=regalo')).toEqual(['10/03/2026;10:00;Rettifica;Conto;10,00;10,00;Regalo']);
    expect(await get('q=VACANZE')).toHaveLength(2);
    expect(await get(`bucketId=${holidays}`)).toEqual(['20/03/2026;10:00;Trasferimento;Vacanze;4,00;4,00;']);
  });

  it('never includes another account, and needs a session', async () => {
    const mine = await account();
    const other = await account();
    await movement(other.id, 'adjustment', '2026-03-10T09:00:00Z', 'Segreto', [[await other.bucket('Altrui'), 1000, 1000]]);
    const response = await app.inject({ method: 'POST', url: '/api/operations/export', cookies: mine.cookies, payload: {} });
    expect(lines(response.body)).toHaveLength(1);
    expect(response.body).not.toContain('Segreto');
    expect((await app.inject({ method: 'POST', url: '/api/operations/export', payload: {} })).statusCode).toBe(401);
  });
});
