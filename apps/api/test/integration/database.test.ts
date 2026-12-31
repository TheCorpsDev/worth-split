import { createHash, randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Runs only against a disposable database, never a real one:
//   TEST_DATABASE_URL=postgres://user:pass@127.0.0.1:5432/db npx vitest run test/integration
// The migrations are applied to it, and every test works on its own accounts.
const databaseUrl = process.env.TEST_DATABASE_URL;
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const timestamp = '2026-08-22T08:00:00.000Z';
const tinyPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03]);

describe.skipIf(!databaseUrl)('against a real PostgreSQL', () => {
  let app: FastifyInstance;
  let pool: pg.Pool;

  // An account with a session cookie, created straight in the database.
  async function account(role: 'user' | 'admin' = 'user', password = 'unused-password') {
    const id = (await pool.query<{ id: string }>(
      'INSERT INTO users(email,password_hash,role) VALUES($1,$2,$3) RETURNING id',
      [`it-${randomUUID()}@example.it`, await argon2.hash(password, { type: argon2.argon2id }), role],
    )).rows[0]!.id;
    await pool.query('INSERT INTO user_settings(user_id) VALUES($1)', [id]);
    const token = randomUUID();
    await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 day')`, [id, sha256(token)]);
    return { id, cookies: { worth_session: token } };
  }

  async function pendingLink(userId: string) {
    const { issuePasswordToken } = await import('../../src/services/passwordLinks.js');
    return issuePasswordToken(pool, userId, 'invite');
  }
  const redeem = (token: string) => app.inject({ method: 'POST', url: '/api/auth/password-reset', payload: { token, newPassword: 'chosen-through-link' } });

  const backup = (operations = 1) => {
    const bucket = (legacyId: string, name: string) => ({
      legacyId, name, description: null, logoBackground: 'auto', withdrawalProtected: false, valueTracking: null, goalTargetCents: null, goalDate: null, type: 'spending', balanceCents: '5000', currency: 'EUR', icon: 'wallet',
      color: '#8B5CF6', monthlyTargetCents: null, sortOrder: 0, includeInTotal: true, inTrends: true, archivedAt: null, createdAt: timestamp, updatedAt: timestamp,
    });
    const [first, second, operation, expense, occurrence] = Array.from({ length: 5 }, () => randomUUID());
    return {
      format: 'worth-split-backup', exportedAt: timestamp,
      buckets: [{ ...bucket(first!, 'Spese'), type: 'goal', goalTargetCents: '300000', goalDate: '2027-09-30', logo: { mime: 'image/png', data: tinyPng.toString('base64') }, logoBackground: 'black', withdrawalProtected: true, valueTracking: 'automatic',
        institution: 'Poste Italiane', productType: 'postal_savings', accountReference: '…1234',
        updateReminder: { everyMonths: 3, startOn: '2026-01-31' }, balanceConfirmedAt: timestamp }, { ...bucket(second!, 'Risparmi'), type: 'pension', productType: 'pension_fund', inTrends: false, archivedAt: timestamp }],
      operations: Array.from({ length: operations }, (_, index) => ({
        legacyId: index === 0 ? operation : randomUUID(), kind: 'distribution', note: index === 0 ? 'Stipendio' : null,
        idempotencyKey: null, occurredAt: timestamp, createdAt: timestamp,
        entries: [
          { bucketLegacyId: first, amountCents: '3000', balanceAfterCents: '3000' },
          { bucketLegacyId: second, amountCents: '2000', balanceAfterCents: '2000' },
        ],
      })),
      templates: [{ legacyId: randomUUID(), name: 'Mensile', mode: 'percentage', createdAt: timestamp, updatedAt: timestamp,
        items: [{ bucketLegacyId: first, percentageBasisPoints: 6000, receivesRemainder: false, sortOrder: 0 }, { bucketLegacyId: second, percentageBasisPoints: 4000, receivesRemainder: true, sortOrder: 1 }] }],
      plannedExpenses: [{ legacyId: expense, bucketLegacyId: first, name: 'Carburante', description: null, category: 'other', amountCents: '10000',
        amountMode: 'estimated', frequency: 'monthly', dueRule: 'end', dueDay: null, dueDate: null, startMonth: '2026-08-01',
        durationMonths: null, archivedAt: null, createdAt: timestamp, updatedAt: timestamp }],
      plannedExpenseOccurrences: [{ legacyId: occurrence, plannedExpenseLegacyId: expense, period: '2026-08-01', amountCents: '10000',
        dueDate: '2026-08-31', status: 'completed', completedAt: timestamp, createdAt: timestamp, updatedAt: timestamp }],
      plannedExpensePayments: [{ legacyId: randomUUID(), occurrenceLegacyId: occurrence, operationLegacyId: operation, amountCents: '3000',
        note: 'Pieno', idempotencyKey: randomUUID(), createdAt: timestamp }],
      plannedExpenseEstimatedTotalVisibility: [{ legacyId: randomUUID(), plannedExpenseLegacyId: expense, effectiveMonth: '2026-08-01',
        includedInEstimatedTotal: false, createdAt: timestamp, updatedAt: timestamp }],
      institutionChecks: [{ institution: 'Poste Italiane', actualBalanceCents: '4800', checkedAt: timestamp }],
      bucketValuations: [
        { bucketLegacyId: second, valuedOn: '2026-07-31', valueCents: '2100', balanceCents: '2000', valuedAt: '2026-07-31T10:00:00.000Z' },
        { bucketLegacyId: second, valuedOn: '2026-08-31', valueCents: '1900', balanceCents: '2000', valuedAt: '2026-08-31T10:00:00.000Z' },
      ],
      bucketHoldings: [
        { bucketLegacyId: first, isin: 'IE00B4L5Y983', name: 'MSCI World', quantity: '1.25', costCents: '9000', lastPurchaseCents: '2500', cashbackCents: '120', createdAt: '2026-07-31T10:00:00.000Z' },
        { bucketLegacyId: second, isin: 'US0378331005', name: 'Apple', quantity: '0.00000001', costCents: '0', lastPurchaseCents: null, cashbackCents: '0', createdAt: '2026-08-31T10:00:00.000Z' },
      ],
      holdingMovements: [
        { bucketLegacyId: first, kind: 'purchase', isin: 'IE00B4L5Y983', name: 'MSCI World', quantity: '1.25', amountCents: '9000', priceEur: '72', createdAt: '2026-07-31T10:00:00.000Z' },
        { bucketLegacyId: second, kind: 'removed', isin: 'FR0000120271', name: 'Total', quantity: '-0.00000001', amountCents: '0', priceEur: null, createdAt: '2026-08-31T10:00:00.000Z' },
      ],
      settings: { currency: 'EUR', locale: 'it-IT', theme: 'dark', hideAmounts: true, quickAmountsCents: ['5000', '7500'], notifyStaleReminder: true, notifyPlannedDue: true, notifyBalanceReminder: false, updatedAt: timestamp },
    };
  };

  // Ids differ after an import; everything else, and every reference, must survive.
  function normalize(data: ReturnType<typeof backup>) {
    const ids = new Map<string, string>();
    const name = (id: string) => { if (!ids.has(id)) ids.set(id, `#${ids.size}`); return ids.get(id)!; };
    // Entries are exported in id order, which is random; nulls stand for absent optional fields.
    const walk = (value: unknown, key = ''): unknown => {
      if (Array.isArray(value)) {
        const items = value.map((item) => walk(item));
        return key === 'entries' ? items.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))) : items;
      }
      if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null).map(([k, v]) => [k, walk(v, k)]));
      if (typeof value === 'string' && /legacyid$/i.test(key)) return name(value);
      if (typeof value === 'string' && /At$/.test(key) && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString();
      return value;
    };
    const copy = structuredClone(data) as Record<string, unknown> & { settings: Record<string, unknown> };
    delete copy.exportedAt;
    delete copy.settings.updatedAt;
    return walk(copy);
  }

  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: databaseUrl, SESSION_SECRET: 'i'.repeat(32), APP_ORIGIN: 'http://localhost:5173', NODE_ENV: 'test', OPERATION_LOG_ENABLED: 'false',
    });
    ({ pool } = await import('../../src/db/pool.js'));
    await (await import('../../src/db/migrate.js')).migrate();
    const { buildApp } = await import('../../src/app.js');
    const { loadConfig } = await import('../../src/config.js');
    app = await buildApp(loadConfig(), { logger: false });
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('gives every connection a statement and idle-transaction deadline', async () => {
    const client = await pool.connect();
    try {
      expect((await client.query('SHOW statement_timeout')).rows[0].statement_timeout).toBe('30s');
      expect((await client.query('SHOW idle_in_transaction_session_timeout')).rows[0].idle_in_transaction_session_timeout).toBe('30s');
      expect((await client.query('SHOW TimeZone')).rows[0].TimeZone).toBe('Europe/Rome');
    } finally { client.release(); }
  });

  it('restores a backup that exports back to the same content, without touching other accounts', async () => {
    const owner = await account();
    const other = await account();
    expect((await app.inject({ method: 'POST', url: '/api/backup/import', cookies: other.cookies, payload: backup() })).statusCode).toBe(204);

    const original = backup();
    expect((await app.inject({ method: 'POST', url: '/api/backup/import', cookies: owner.cookies, payload: original })).statusCode).toBe(204);
    const exported = await app.inject({ method: 'GET', url: '/api/backup/export', cookies: owner.cookies });
    expect(exported.statusCode).toBe(200);
    expect(normalize(exported.json())).toEqual(normalize(original));

    // A second round trip through the API keeps the content as well.
    expect((await app.inject({ method: 'POST', url: '/api/backup/import', cookies: owner.cookies, payload: exported.json() })).statusCode).toBe(204);
    const again = await app.inject({ method: 'GET', url: '/api/backup/export', cookies: owner.cookies });
    expect(normalize(again.json())).toEqual(normalize(original));

    const otherCounts = await pool.query('SELECT (SELECT count(*) FROM buckets WHERE user_id=$1)::int AS buckets,(SELECT count(*) FROM operations WHERE user_id=$1)::int AS operations', [other.id]);
    expect(otherCounts.rows[0]).toEqual({ buckets: 2, operations: 1 });
  });

  it('keeps a bucket logo private to its owner and across edits that do not mention it', async () => {
    const owner = await account();
    const admin = await account('admin');
    const body = { name: 'Libretto', description: null, type: 'saving', icon: '💰', color: '#8B7CF6', monthlyTargetCents: null };
    const created = await app.inject({ method: 'POST', url: '/api/buckets', cookies: owner.cookies, payload: { ...body, logo: `data:image/png;base64,${tinyPng.toString('base64')}` } });
    expect(created.statusCode).toBe(201);
    const id = created.json().id as string;

    const logo = await app.inject({ method: 'GET', url: `/api/buckets/${id}/logo`, cookies: owner.cookies });
    expect(logo.statusCode).toBe(200);
    expect(logo.headers['content-type']).toBe('image/png');
    expect(logo.rawPayload.equals(tinyPng)).toBe(true);
    expect((await app.inject({ method: 'GET', url: `/api/buckets/${id}/logo`, cookies: admin.cookies })).statusCode).toBe(404);

    const version = (await app.inject({ method: 'GET', url: '/api/dashboard', cookies: owner.cookies })).json().buckets[0].logoVersion;
    expect(version).toMatch(/^\d+$/);

    // An edit that does not send the logo (an older client) leaves it in place.
    expect((await app.inject({ method: 'PATCH', url: `/api/buckets/${id}`, cookies: owner.cookies, payload: { ...body, name: 'Libretto postale' } })).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: `/api/buckets/${id}/logo`, cookies: owner.cookies })).statusCode).toBe(200);

    expect((await app.inject({ method: 'PATCH', url: `/api/buckets/${id}`, cookies: owner.cookies, payload: { ...body, logo: null } })).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: `/api/buckets/${id}/logo`, cookies: owner.cookies })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/dashboard', cookies: owner.cookies })).json().buckets[0].logoVersion).toBeNull();
  });

  it('groups buckets by institution and compares them with the balance read there, without moving money', async () => {
    const owner = await account();
    const other = await account();
    const base = { description: null, type: 'saving', icon: '💰', color: '#8B7CF6', monthlyTargetCents: null };
    const make = async (cookies: Record<string, string>, name: string, extra: object) => {
      const response = await app.inject({ method: 'POST', url: '/api/buckets', cookies, payload: { ...base, name, ...extra } });
      expect(response.statusCode).toBe(201);
      return response.json().id as string;
    };
    const first = await make(owner.cookies, 'Libretto', { institution: 'Poste Italiane', productType: 'postal_savings' });
    // The same institution typed differently joins the existing group.
    const second = await make(owner.cookies, 'Viaggi', { institution: '  poste   italiane ' });
    await make(owner.cookies, 'Contanti', {});
    await make(other.cookies, 'Estraneo', { institution: 'Poste Italiane' });
    await pool.query('UPDATE buckets SET balance_cents=10000 WHERE id=$1', [first]);
    await pool.query('UPDATE buckets SET balance_cents=2500,include_in_total=false WHERE id=$1', [second]);

    const list = async () => (await app.inject({ method: 'GET', url: '/api/institutions', cookies: owner.cookies })).json().institutions;
    expect(await list()).toMatchObject([{ name: 'Poste Italiane', balanceCents: '12500', bucketCount: 2, actualBalanceCents: null, differenceCents: null }]);

    const check = (institution: string, actualBalanceCents: string | null, cookies = owner.cookies) =>
      app.inject({ method: 'PUT', url: '/api/institutions/check', cookies, payload: { institution, actualBalanceCents } });
    expect((await check('Poste Italiane', '12000')).statusCode).toBe(204);
    // The excluded bucket still counts: the money is at the institution anyway.
    expect(await list()).toMatchObject([{ actualBalanceCents: '12000', differenceCents: '-500' }]);
    expect((await check('Poste Italiane', '12500')).statusCode).toBe(204);
    expect(await list()).toMatchObject([{ differenceCents: '0' }]);
    expect((await check('Fineco', '1')).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/institutions', cookies: other.cookies })).json().institutions[0].actualBalanceCents).toBeNull();

    // Reconciling never touches balances or the ledger.
    expect((await pool.query('SELECT balance_cents::text AS b FROM buckets WHERE id=$1', [first])).rows[0].b).toBe('10000');
    expect((await pool.query('SELECT count(*)::int AS n FROM operations WHERE user_id=$1', [owner.id])).rows[0].n).toBe(0);

    // A bucket that is left alone with no institution drops out; clearing the field keeps the other fields.
    expect((await app.inject({ method: 'PATCH', url: `/api/buckets/${second}`, cookies: owner.cookies, payload: { ...base, name: 'Viaggi', institution: null } })).statusCode).toBe(204);
    expect(await list()).toMatchObject([{ bucketCount: 1, balanceCents: '10000', differenceCents: '2500' }]);
    expect((await check('Poste Italiane', null)).statusCode).toBe(204);
    expect(await list()).toMatchObject([{ actualBalanceCents: null }]);
    // Editing without the institution fields (an older client) keeps them.
    expect((await app.inject({ method: 'PATCH', url: `/api/buckets/${first}`, cookies: owner.cookies, payload: { ...base, name: 'Libretto postale' } })).statusCode).toBe(204);
    expect((await pool.query('SELECT institution,product_type FROM buckets WHERE id=$1', [first])).rows[0]).toEqual({ institution: 'Poste Italiane', product_type: 'postal_savings' });
  });

  it('follows the market value of a bucket beside its balance, one value a day, for its owner only', async () => {
    const owner = await account();
    const other = await account();
    const send = (method: 'GET' | 'PUT' | 'POST' | 'DELETE', url: string, payload?: object, cookies = owner.cookies) =>
      app.inject({ method, url, cookies, remoteAddress: '192.0.2.30', ...(payload ? { payload } : {}) });
    const created = await send('POST', '/api/buckets', { name: 'Fondo', description: null, type: 'pension', icon: '💰', color: '#8B7CF6', monthlyTargetCents: null });
    const id = created.json().id as string;
    const adjust = async (mode: string, amountCents: string) => expect((await send('POST', `/api/buckets/${id}/adjust`, { mode, amountCents, note: '', idempotencyKey: randomUUID() })).statusCode).toBe(201);
    const read = async () => { const row = (await send('GET', '/api/dashboard')).json(); return { total: row.totalCents, balance: row.buckets[0].balanceCents, market: row.buckets[0].marketValue }; };
    const today = (await pool.query(`SELECT to_char(CURRENT_DATE,'YYYY-MM-DD') AS d`)).rows[0].d as string;

    await adjust('add', '654000');
    expect((await read()).market).toBeNull();
    await pool.query('UPDATE buckets SET balance_confirmed_at=NULL WHERE id=$1', [id]);
    expect((await send('PUT', `/api/buckets/${id}/valuation`, { valueCents: '1' })).statusCode).toBe(204);
    // The same day again: the value is corrected, not added.
    expect((await send('PUT', `/api/buckets/${id}/valuation`, { valueCents: '654000' })).statusCode).toBe(204);
    expect((await send('GET', `/api/buckets/${id}/valuations`)).json().valuations).toEqual([{ valuedOn: today, valueCents: '654000', balanceCents: '654000' }]);
    expect(await read()).toEqual({ total: '654000', balance: '654000', market: { valueCents: '654000', balanceCents: '654000', valuedOn: today, investedCents: null } });
    // A value answers the update reminder too.
    expect((await pool.query('SELECT balance_confirmed_at IS NOT NULL AS ok FROM buckets WHERE id=$1', [id])).rows[0].ok).toBe(true);

    // Setting the balance corrects the money paid in; the latest value stays as read. A payment keeps the snapshot.
    await pool.query(`INSERT INTO bucket_valuations(bucket_id,user_id,valued_on,value_cents,balance_cents) VALUES($1,$2,CURRENT_DATE-30,600000,600000)`, [id, owner.id]);
    await adjust('set', '622000');
    expect((await read()).market).toEqual({ valueCents: '654000', balanceCents: '622000', valuedOn: today, investedCents: null });
    await adjust('add', '10000');
    expect((await read()).market.balanceCents).toBe('622000');
    await adjust('set', '654000');
    expect((await read()).market.balanceCents).toBe('644000');
    const history = (await send('GET', `/api/buckets/${id}/valuations`)).json().valuations;
    expect(history).toHaveLength(2);
    expect(history[1]).toMatchObject({ valueCents: '600000', balanceCents: '600000' });

    // Nobody else reads, writes or deletes it.
    expect((await send('GET', `/api/buckets/${id}/valuations`, undefined, other.cookies)).json().valuations).toEqual([]);
    expect((await send('PUT', `/api/buckets/${id}/valuation`, { valueCents: '5' }, other.cookies)).statusCode).toBe(404);
    expect((await send('DELETE', `/api/buckets/${id}/valuations/${today}`, undefined, other.cookies)).statusCode).toBe(404);
    expect((await send('DELETE', `/api/buckets/${id}/valuations`, undefined, other.cookies)).statusCode).toBe(404);
    expect((await send('PUT', `/api/buckets/${id}/valuation`, { valueCents: '-5' })).statusCode).toBe(400);
    expect((await send('DELETE', `/api/buckets/${id}/valuations/2026-02-31`)).statusCode).toBe(400);

    expect((await send('DELETE', `/api/buckets/${id}/valuations/${today}`)).statusCode).toBe(204);
    expect((await read()).market).toMatchObject({ valueCents: '600000' });
    expect((await send('DELETE', `/api/buckets/${id}/valuations`)).statusCode).toBe(204);
    expect(await read()).toEqual({ total: '654000', balance: '654000', market: null });

    for (const mode of ['partial', 'total']) {
      const target = (await pool.query('SELECT id FROM buckets WHERE user_id=$1', [owner.id])).rows[0].id;
      expect((await send('PUT', `/api/buckets/${target}/valuation`, { valueCents: '7' })).statusCode).toBe(204);
      const { resetUserData } = await import('../../src/services/dataReset.js');
      const client = await pool.connect();
      try { await resetUserData(client, owner.id, mode as 'partial' | 'total'); } finally { client.release(); }
      expect((await pool.query('SELECT count(*)::int AS n FROM bucket_valuations WHERE user_id=$1', [owner.id])).rows[0].n).toBe(0);
    }
  });

  it('downloads the logo of a security once and keeps it for everyone', async () => {
    const owner = await account();
    const other = await account();
    const get = (isin: string, cookies?: Record<string, string>, theme = 'dark') => app.inject({ method: 'GET', url: `/api/instruments/${isin}/logo?theme=${theme}`, remoteAddress: '192.0.2.32', ...(cookies ? { cookies } : {}) });
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><path d="M0 0h40v40H0z" fill="#fff"/></svg>';
    const outside = vi.fn(async (url: string) => url.includes('GB0005405286')
      ? new Response(svg, { headers: { 'content-type': 'image/svg+xml' } })
      : new Response('no', { status: url.includes('DE0007164600') ? 500 : 403 }));
    // I loghi sono di tutti e restano: su un database già usato ci sono ancora quelli del giro prima.
    await pool.query('DELETE FROM instrument_logos WHERE isin=ANY($1::text[])', [['GB0005405286', 'FR0000120271', 'DE0007164600']]);
    vi.stubGlobal('fetch', outside);
    try {
      expect((await get('GB0005405286')).statusCode).toBe(401);
      expect((await get('GB0005405287', owner.cookies)).statusCode).toBe(400);
      expect((await get('GB0005405286', owner.cookies, 'blue')).statusCode).toBe(400);
      expect(outside).not.toHaveBeenCalled();

      const first = await get('GB0005405286', owner.cookies);
      expect([first.statusCode, first.body]).toEqual([200, svg]);
      expect(first.headers).toMatchObject({ 'content-type': 'image/svg+xml', 'cache-control': 'private, max-age=2592000', 'x-content-type-options': 'nosniff' });
      expect(first.headers['content-security-policy']).toContain('sandbox');
      expect((await get('GB0005405286', other.cookies)).body).toBe(svg);
      expect(outside).toHaveBeenCalledTimes(1);
      // Ogni tema ha il suo disegno.
      expect((await get('GB0005405286', owner.cookies, 'light')).body).toBe(svg);
      expect(outside.mock.calls.map(([url]) => url.split('/').at(-1))).toEqual(['dark.min.svg', 'light.min.svg']);

      // Un logo che non esiste si ricorda, una fonte che non risponde no.
      for (const [isin, calls] of [['FR0000120271', 1], ['DE0007164600', 2]] as const) {
        outside.mockClear();
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const missing = await get(isin, owner.cookies);
          expect([missing.statusCode, missing.headers['cache-control']]).toEqual([404, 'no-store']);
        }
        expect(outside).toHaveBeenCalledTimes(calls);
      }
      // Dopo un mese si riprova, e un titolo mai aggiunto non resta per sempre.
      await pool.query("UPDATE instrument_logos SET checked_at=now()-interval '31 days' WHERE isin=ANY($1::text[])", [['FR0000120271', 'GB0005405286']]);
      outside.mockClear();
      await get('FR0000120271', owner.cookies);
      expect(outside).toHaveBeenCalledTimes(1);
      expect((await pool.query("SELECT isin FROM instrument_logos WHERE isin='GB0005405286'")).rows).toEqual([]);
    } finally { vi.unstubAllGlobals(); }
  });

  it('values a bucket from the prices of its securities, without touching its balance', async () => {
    const owner = await account();
    const other = await account();
    const send = (method: 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object, cookies = owner.cookies) =>
      app.inject({ method, url, cookies, remoteAddress: '192.0.2.31', ...(payload ? { payload } : {}) });
    const world = 'IE00B4L5Y983';
    const apple = 'US0378331005';
    // Known prices, checked just now: nothing is asked to the outside.
    const setPrice = (isin: string, price: string) => pool.query(
      `INSERT INTO instrument_prices(isin,name,price_eur,priced_at) VALUES($1,$1,$2,now()) ON CONFLICT(isin) DO UPDATE SET price_eur=EXCLUDED.price_eur,checked_at=now()`, [isin, price]);
    await setPrice(world, '131.03');
    await setPrice(apple, '200');
    const id = (await send('POST', '/api/buckets', { name: 'ETF', description: null, type: 'investment', icon: '💰', color: '#8B7CF6', monthlyTargetCents: null })).json().id as string;
    const adjust = async (mode: string, amountCents: string) => expect((await send('POST', `/api/buckets/${id}/adjust`, { mode, amountCents, note: '', idempotencyKey: randomUUID() })).statusCode).toBe(201);
    const read = async () => { const row = (await send('GET', '/api/dashboard')).json(); return { total: row.totalCents, ...row.buckets[0].marketValue }; };
    const list = async (cookies = owner.cookies) => (await send('GET', `/api/buckets/${id}/holdings`, undefined, cookies)).json().holdings;
    await adjust('add', '100000');

    expect((await send('GET', `/api/instruments/${world.toLowerCase()}`)).json()).toMatchObject({ isin: world, priceEur: '131.03' });
    expect((await send('GET', '/api/instruments/IE00B4L5Y984')).statusCode).toBe(400);

    // Exact shares: 2.5 x 131.03 = 327.575, rounded to the cent. The 700 not invested yet still count.
    expect((await send('POST', `/api/buckets/${id}/holdings`, { isin: world, name: 'World', quantity: '2.5', costCents: '30000' })).statusCode).toBe(204);
    expect(await read()).toMatchObject({ total: '100000', valueCents: String(32758 + 70000), balanceCents: '100000', investedCents: '30000' });
    expect((await send('POST', `/api/buckets/${id}/holdings`, { isin: world, name: 'World', quantity: '1', costCents: '0' })).json()).toEqual({ error: 'HOLDING_EXISTS' });
    // From what it is worth: 700 euro at 200 each.
    expect((await send('POST', `/api/buckets/${id}/holdings`, { isin: apple, name: 'Apple', valueCents: '70000', costCents: '70000' })).statusCode).toBe(204);
    const [first, second] = await list();
    expect(first).toMatchObject({ isin: apple, quantity: '3.5', valueCents: '70000', costCents: '70000', priceEur: '200' });
    expect(second).toMatchObject({ isin: world, quantity: '2.5', valueCents: '32758' });
    for (const body of [{}, { quantity: '1', valueCents: '1' }, { quantity: '0' }, { quantity: '1.123456789' }, { quantity: '-1' }]) {
      expect((await send('PATCH', `/api/buckets/${id}/holdings/${first.id}`, { name: 'Apple', costCents: '1', ...body })).statusCode).toBe(400);
    }

    // A value typed by hand would be overwritten by the next price, so it is refused.
    expect((await send('PUT', `/api/buckets/${id}/valuation`, { valueCents: '5' })).json()).toEqual({ error: 'VALUE_IS_AUTOMATIC' });

    // A purchase buys shares at the latest price; the same request twice counts once.
    const purchase = { items: [{ holdingId: first.id, amountCents: '10000', costCents: '70000' }, { holdingId: second.id, amountCents: '13103', costCents: '30000' }] };
    expect((await send('POST', `/api/buckets/${id}/holdings/purchases`, purchase)).statusCode).toBe(204);
    expect((await send('POST', `/api/buckets/${id}/holdings/purchases`, purchase)).json()).toEqual({ error: 'HOLDING_CHANGED' });
    // One outdated line stops the whole purchase.
    expect((await send('POST', `/api/buckets/${id}/holdings/purchases`, { items: [{ holdingId: first.id, amountCents: '1', costCents: '80000' }, { holdingId: second.id, amountCents: '1', costCents: '1' }] })).statusCode).toBe(409);
    expect(await list()).toMatchObject([{ quantity: '4', costCents: '80000' }, { quantity: '3.5', costCents: '43103' }]);
    // The split is remembered, and a purchase of one security alone replaces it whole.
    expect(await list()).toMatchObject([{ lastPurchaseCents: '10000' }, { lastPurchaseCents: '13103' }]);
    // More invested than paid in: only the securities count.
    expect(await read()).toMatchObject({ total: '100000', valueCents: String(80000 + 45861), balanceCents: '100000' });
    // Correcting the money paid in values the bucket again at once.
    await adjust('set', '130000');
    expect(await read()).toMatchObject({ valueCents: String(80000 + 45861 + 6897), balanceCents: '130000' });

    // The job: new prices for everyone, one source call per security, and a missing price keeps the last one.
    const { refreshPrices } = await import('../../src/services/holdings.js');
    const asked: string[] = [];
    const sources = {
      fetchQuote: async (isin: string) => { asked.push(isin); return isin === apple ? { priceEur: '210.00000000', pricedAt: new Date() } : null; },
      findInstrument: async () => null,
    };
    const result = await refreshPrices(pool, sources);
    expect(asked.filter((isin) => isin === apple)).toHaveLength(1);
    expect(result.failed).toBeGreaterThan(0);
    expect(await read()).toMatchObject({ valueCents: String(84000 + 45861 + 6897) });
    // An older price from the other source never replaces a newer one.
    await refreshPrices(pool, { ...sources, fetchQuote: async (isin) => isin === apple ? { priceEur: '1.00000000', pricedAt: new Date(Date.now() - 86_400_000) } : null });
    expect((await list())[0]).toMatchObject({ priceEur: '210' });

    // Cashback adds shares and value, not cost; the same request twice counts once.
    const before = await read();
    const cashback = (amountCents: string, cashbackCents: string, cookies = owner.cookies) => send('POST', `/api/buckets/${id}/holdings/${first.id}/cashback`, { amountCents, cashbackCents }, cookies);
    expect((await cashback('2100', '0')).statusCode).toBe(204);
    expect((await cashback('2100', '0')).json()).toEqual({ error: 'HOLDING_CHANGED' });
    expect((await cashback('0', '2100')).statusCode).toBe(400);
    expect((await cashback('100', '2100', other.cookies)).statusCode).toBe(404);
    expect((await list())[0]).toMatchObject({ quantity: '4.1', costCents: '80000', cashbackCents: '2100', lastPurchaseCents: '10000' });
    expect(await read()).toEqual({ ...before, valueCents: String(BigInt(before.valueCents) + 2100n) });
    expect((await send('POST', `/api/buckets/${id}/holdings/purchases`, { items: [{ holdingId: second.id, amountCents: '1', costCents: '43103' }] })).statusCode).toBe(204);
    expect(await list()).toMatchObject([{ lastPurchaseCents: null }, { lastPurchaseCents: '1' }]);

    // The history says how each amount was split, the latest first, and only what really happened.
    type Movement = { kind: string; isin: string; quantity: string; amountCents: string; priceEur: string; createdAt: string };
    const history = async (query = '', cookies = owner.cookies) => (await send('GET', `/api/buckets/${id}/holdings/movements${query}`, undefined, cookies)).json() as { movements: Movement[]; hasMore: boolean; securities: object[] };
    const all = await history();
    expect(all.movements.map((row) => [row.kind, row.isin, row.quantity, row.amountCents])).toEqual([
      ['purchase', world, '0.00007632', '1'], ['cashback', apple, '0.1', '2100'],
      ['purchase', world, '1', '13103'], ['purchase', apple, '0.5', '10000'],
      ['added', apple, '3.5', '70000'], ['added', world, '2.5', '30000'],
    ]);
    expect(all.movements[2]!.createdAt).toBe(all.movements[3]!.createdAt);
    expect(all.movements[3]!.priceEur).toBe('200');
    expect(all.securities).toEqual([{ isin: world, name: 'World' }, { isin: apple, name: 'Apple' }]);
    expect((await history(`?isin=${apple}`)).movements).toHaveLength(3);
    expect(await history('?limit=2&offset=1')).toMatchObject({ hasMore: true, movements: [{ kind: 'cashback' }, { kind: 'purchase', isin: world }] });
    expect(await history('', other.cookies)).toEqual({ movements: [], hasMore: false, securities: [] });
    // A new name is not a movement; a corrected cost is.
    expect((await send('PATCH', `/api/buckets/${id}/holdings/${first.id}`, { name: 'Apple Inc', quantity: '4.1', costCents: '80000' })).statusCode).toBe(204);
    expect((await history()).movements).toHaveLength(6);
    expect((await send('PATCH', `/api/buckets/${id}/holdings/${first.id}`, { name: 'Apple', quantity: '4.1', costCents: '79000' })).statusCode).toBe(204);
    expect((await history()).movements[0]).toMatchObject({ kind: 'edited', isin: apple, quantity: '0', amountCents: '-1000' });
    expect((await send('PATCH', `/api/buckets/${id}/holdings/${first.id}`, { name: 'Apple', quantity: '4.1', costCents: '80000' })).statusCode).toBe(204);
    // Shares and costs held are always the sum of their history.
    expect((await pool.query(
      `SELECT h.isin FROM bucket_holdings h JOIN holding_movements m ON m.bucket_id=h.bucket_id AND m.isin=h.isin WHERE h.bucket_id=$1
       GROUP BY h.id HAVING SUM(m.quantity)<>h.quantity OR SUM(m.amount_cents) FILTER (WHERE m.kind<>'cashback')<>h.cost_cents`, [id])).rows).toEqual([]);

    // Nobody else sees or changes them.
    expect(await list(other.cookies)).toEqual([]);
    for (const [method, path, body] of [
      ['POST', 'holdings', { isin: world, name: 'x', quantity: '1', costCents: '1' }], ['PATCH', `holdings/${first.id}`, { name: 'x', quantity: '1', costCents: '1' }],
      ['DELETE', `holdings/${first.id}`, undefined], ['POST', 'holdings/purchases', { items: [{ holdingId: first.id, amountCents: '1', costCents: '80000' }] }],
    ] as const) expect((await send(method, `/api/buckets/${id}/${path}`, body, other.cookies)).statusCode).toBe(404);
    const strange = (await send('POST', '/api/buckets', { name: 'Altro', description: null, type: 'investment', icon: '💰', color: '#8B7CF6', monthlyTargetCents: null }, other.cookies)).json().id as string;
    expect((await send('PATCH', `/api/buckets/${strange}/holdings/${first.id}`, { name: 'x', quantity: '1', costCents: '1' }, other.cookies)).statusCode).toBe(404);
    expect((await send('POST', `/api/buckets/${strange}/holdings/purchases`, { items: [{ holdingId: first.id, amountCents: '1', costCents: '80000' }] }, other.cookies)).statusCode).toBe(409);

    // An unknown ISIN with both sources down is an answer, not an error.
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect((await send('POST', `/api/buckets/${id}/holdings`, { isin: 'IT0003128367', name: 'Enel', quantity: '1', costCents: '1' })).json()).toEqual({ error: 'INSTRUMENT_NOT_FOUND' });
    vi.unstubAllGlobals();

    // By hand and back: the choice deletes nothing, and prices wait while it is by hand.
    const track = (valueTracking?: string | null) => send('PATCH', `/api/buckets/${id}`, { name: 'ETF', description: null, type: 'investment', icon: '💰', color: '#8B7CF6', monthlyTargetCents: null, ...(valueTracking !== undefined ? { valueTracking } : {}) });
    const automatic = await read();
    expect((await track('manual')).statusCode).toBe(204);
    expect(await read()).toMatchObject({ valueCents: automatic.valueCents, investedCents: null });
    expect((await send('PUT', `/api/buckets/${id}/valuation`, { valueCents: '7' })).statusCode).toBe(204);
    await refreshPrices(pool, sources);
    expect(await read()).toMatchObject({ valueCents: '7', investedCents: null });
    expect((await send('DELETE', `/api/buckets/${id}/holdings/${second.id}`)).json()).toEqual({ error: 'VALUE_IS_MANUAL' });
    expect((await track()).statusCode).toBe(204);
    expect(await read()).toMatchObject({ valueCents: '7' });
    expect((await track(null)).statusCode).toBe(204);
    expect(await read()).toEqual({ total: '130000' });
    expect((await track('automatic')).statusCode).toBe(204);
    expect(await read()).toEqual(automatic);
    expect((await track('sempre')).statusCode).toBe(400);

    // Without securities an automatic bucket has no value to show, and still takes none typed by hand.
    expect((await send('DELETE', `/api/buckets/${id}/holdings/${second.id}`)).statusCode).toBe(204);
    expect((await send('DELETE', `/api/buckets/${id}/holdings/${first.id}`)).statusCode).toBe(204);
    expect(await read()).toEqual({ total: '130000' });
    expect((await history()).movements[0]).toMatchObject({ kind: 'removed', isin: apple, quantity: '-4.1', amountCents: '-80000' });
    expect((await send('PUT', `/api/buckets/${id}/valuation`, { valueCents: '5' })).statusCode).toBe(409);

    // Stopping removes securities and values together; both resets do too.
    expect((await send('POST', `/api/buckets/${id}/holdings`, { isin: apple, name: 'Apple', quantity: '1', costCents: '1' })).statusCode).toBe(204);
    expect((await send('DELETE', `/api/buckets/${id}/valuations`)).statusCode).toBe(204);
    expect(await list()).toEqual([]);
    expect((await history()).movements).toEqual([]);
    expect((await send('POST', `/api/buckets/${id}/holdings`, { isin: apple, name: 'Apple', quantity: '1', costCents: '1' })).statusCode).toBe(204);
    expect((await send('POST', '/api/backup/reset', { mode: 'partial', confirmation: 'RESET_PARTIAL' })).statusCode).toBe(204);
    expect((await pool.query('SELECT (SELECT count(*) FROM bucket_holdings WHERE user_id=$1)::int+(SELECT count(*) FROM holding_movements WHERE user_id=$1)::int AS n', [owner.id])).rows[0].n).toBe(0);
  });

  it('imports a backup close to the 2 MiB limit in a few seconds', async () => {
    const owner = await account();
    const large = backup(5000);
    expect(Buffer.byteLength(JSON.stringify(large))).toBeGreaterThan(1_500_000);
    const started = Date.now();
    const response = await app.inject({ method: 'POST', url: '/api/backup/import', cookies: owner.cookies, payload: large });
    const elapsed = Date.now() - started;
    expect(response.statusCode).toBe(204);
    expect(elapsed).toBeLessThan(5_000);
    expect((await pool.query('SELECT count(*)::int AS count FROM operation_entries e JOIN operations o ON o.id=e.operation_id WHERE o.user_id=$1', [owner.id])).rows[0].count).toBe(10_000);
  });

  it('gives back a backup far above 2 MiB exactly as it was exported', async () => {
    const owner = await account();
    const original = backup(30_000);
    expect(Buffer.byteLength(JSON.stringify(original))).toBeGreaterThan(9_000_000);
    // Its own address: the other tests here use up the imports allowed per minute.
    const send = (url: string, payload: object) => app.inject({ method: 'POST', url, cookies: owner.cookies, payload, remoteAddress: '192.0.2.10' });
    expect((await send('/api/backup/validate', original)).statusCode).toBe(200);
    expect((await send('/api/backup/import', original)).statusCode).toBe(204);
    const exported = (await app.inject({ method: 'GET', url: '/api/backup/export', cookies: owner.cookies })).json();
    expect((await send('/api/backup/import', exported)).statusCode).toBe(204);
    const again = (await app.inject({ method: 'GET', url: '/api/backup/export', cookies: owner.cookies })).json();
    expect(again.operations).toHaveLength(30_000);
    expect({ ...again, operations: again.operations.length, buckets: again.buckets.map((bucket: { name: string; balanceCents: string }) => [bucket.name, bucket.balanceCents]) })
      .toMatchObject({ operations: 30_000, buckets: [['Spese', '5000'], ['Risparmi', '5000']] });
    const sums = (await pool.query('SELECT count(*)::int AS entries,sum(e.amount_cents)::text AS total FROM operation_entries e JOIN operations o ON o.id=e.operation_id WHERE o.user_id=$1', [owner.id])).rows[0];
    expect(sums).toEqual({ entries: 60_000, total: '150000000' });
  }, 40_000);

  it('revokes an older password link on every credential change', async () => {
    const admin = await account('admin');
    const target = await account('user', 'current-password-1');

    let link = await pendingLink(target.id);
    expect((await app.inject({ method: 'PATCH', url: `/api/admin/users/${target.id}`, cookies: admin.cookies, payload: { email: `moved-${randomUUID()}@example.it`, firstName: null, lastName: null } })).statusCode).toBe(200);
    expect((await redeem(link)).statusCode).toBe(400);

    link = await pendingLink(target.id);
    expect((await app.inject({ method: 'POST', url: `/api/admin/users/${target.id}/reset-password`, cookies: admin.cookies, payload: { temporaryPassword: 'temporary-pass-1' } })).statusCode).toBe(204);
    expect((await redeem(link)).statusCode).toBe(400);

    link = await pendingLink(target.id);
    expect((await app.inject({ method: 'PATCH', url: `/api/admin/users/${target.id}/status`, cookies: admin.cookies, payload: { isActive: false } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PATCH', url: `/api/admin/users/${target.id}/status`, cookies: admin.cookies, payload: { isActive: true } })).statusCode).toBe(200);
    expect((await redeem(link)).statusCode).toBe(400);

    await pool.query('UPDATE users SET password_hash=$1,must_change_password=false WHERE id=$2', [await argon2.hash('current-password-1', { type: argon2.argon2id }), target.id]);
    const session = randomUUID();
    await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 day')`, [target.id, sha256(session)]);
    link = await pendingLink(target.id);
    expect((await app.inject({ method: 'POST', url: '/api/profile/password', cookies: { worth_session: session }, payload: { currentPassword: 'current-password-1', newPassword: 'personal-password-2' } })).statusCode).toBe(204);
    expect((await redeem(link)).statusCode).toBe(400);

    // The administrator sees an invitation until it is used or revoked, never a plain password reset.
    const invitation = async () => (await app.inject({ method: 'GET', url: '/api/admin/users', cookies: admin.cookies })).json().users.find((user: { id: string }) => user.id === target.id).inviteExpiresAt;
    const { issuePasswordToken } = await import('../../src/services/passwordLinks.js');
    await issuePasswordToken(pool, target.id, 'reset');
    expect(await invitation()).toBeNull();
    const invite = await issuePasswordToken(pool, target.id, 'invite');
    expect(Date.parse(await invitation())).toBeGreaterThan(Date.now());
    expect((await redeem(invite)).statusCode).toBe(204);
    expect(await invitation()).toBeNull();

    // A link nobody revoked still works: the checks above are not vacuous.
    link = await pendingLink(target.id);
    expect((await redeem(link)).statusCode).toBe(204);
  });

  it('always keeps an administrator, whatever arrives at the same time', async () => {
    const setRole = (from: { cookies: { worth_session: string } }, id: string) => app.inject({ method: 'PATCH', url: `/api/admin/users/${id}/role`, cookies: from.cookies, payload: { role: 'user' } });
    for (let round = 0; round < 15; round += 1) {
      const admins = await Promise.all([account('admin'), account('admin'), account('admin')]);
      // Ognuno toglie il ruolo al successivo, in cerchio.
      const answers = await Promise.all(admins.map((admin, index) => setRole(admin, admins[(index + 1) % admins.length]!.id)));
      expect(answers.map((answer) => answer.statusCode).every((status) => [200, 403].includes(status))).toBe(true);
      const left = await pool.query(`SELECT id FROM users WHERE role='admin' AND id=ANY($1)`, [admins.map((admin) => admin.id)]);
      expect(left.rows.length).toBeGreaterThan(0);
    }
  });

  it('leaves an invitation usable whoever asks for a password reset, and one reset link at a time', async () => {
    const { registerAuth } = await import('../../src/auth.js');
    const { loadConfig } = await import('../../src/config.js');
    const cookie = (await import('@fastify/cookie')).default;
    const { default: Fastify } = await import('fastify');
    const sent: string[] = [];
    let accept = true;
    const mailApp = Fastify();
    await mailApp.register(cookie);
    registerAuth(mailApp, loadConfig(), { enabled: true, send: async (message) => { if (!accept) throw new Error('refused'); sent.push(/#token=([\w-]+)/.exec(message.text)![1]!); } });
    const target = await account();
    const { email } = (await pool.query<{ email: string }>('SELECT email FROM users WHERE id=$1', [target.id])).rows[0]!;
    const links = async () => (await pool.query<{ token_hash: string; purpose: string }>('SELECT token_hash,purpose FROM password_tokens WHERE user_id=$1 ORDER BY created_at', [target.id])).rows;
    const request = async (expected: number) => {
      // Un link al minuto: qui il minuto passa subito.
      await pool.query(`UPDATE password_tokens SET created_at=created_at-interval '2 minutes' WHERE user_id=$1`, [target.id]);
      await mailApp.inject({ method: 'POST', url: '/api/auth/password-reset/request', payload: { email } });
      await vi.waitFor(async () => expect(await links()).toHaveLength(expected));
    };

    const invite = await pendingLink(target.id);
    await request(2);
    expect((await links()).map((link) => link.purpose)).toEqual(['invite', 'reset']);
    // Un invio rifiutato non annulla il link già arrivato.
    accept = false;
    await request(3);
    expect((await links())[1]!.token_hash).toBe(sha256(sent[0]!));
    accept = true;
    await request(2);
    expect((await links()).map((link) => link.token_hash)).toEqual([sha256(invite), sha256(sent[1]!)]);
    // Usarne uno li chiude tutti.
    expect((await redeem(invite)).statusCode).toBe(204);
    expect(await links()).toEqual([]);
    await mailApp.close();
  });

  it('treats a backup row the database refuses as a wrong file, and changes nothing', async () => {
    const owner = await account();
    const send = (payload: object) => app.inject({ method: 'POST', url: '/api/backup/import', cookies: owner.cookies, payload, headers: { 'x-forwarded-for': '10.8.8.8' } });
    expect((await send(backup())).statusCode).toBe(204);
    // Una regola che lo schema non conosce: la aggiunge il test, e la toglie.
    await pool.query(`ALTER TABLE buckets ADD CONSTRAINT test_refused CHECK (name <> 'Rifiutato') NOT VALID`);
    try {
      const wrong = backup();
      wrong.buckets[0]!.name = 'Rifiutato';
      const response = await send(wrong);
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ error: 'INVALID_INPUT' });
    } finally { await pool.query('ALTER TABLE buckets DROP CONSTRAINT test_refused'); }
    expect((await pool.query('SELECT name FROM buckets WHERE user_id=$1 ORDER BY name', [owner.id])).rows).toEqual([{ name: 'Risparmi' }, { name: 'Spese' }]);
  });

  it('asks for prices one account at a time, so nobody waits for who holds the most', async () => {
    const { refreshPrices } = await import('../../src/services/holdings.js');
    const { isinSchema } = await import('../../src/services/isin.js');
    const isinOf = (prefix: string, index: number) => Array.from({ length: 10 }, (_, digit) => `${prefix}${String(index).padStart(9, '0')}${digit}`).find((isin) => isinSchema.safeParse(isin).success)!;
    await pool.query('DELETE FROM bucket_holdings');
    const hold = async (isins: string[]) => {
      const owner = await account();
      const bucket = (await pool.query<{ id: string }>(`INSERT INTO buckets(user_id,name,type,icon,color,value_tracking) VALUES($1,'ETF','investment','wallet','#8B5CF6','automatic') RETURNING id`, [owner.id])).rows[0]!.id;
      await pool.query(`INSERT INTO bucket_holdings(bucket_id,user_id,isin,name,quantity,cost_cents) SELECT $1,$2,isin,'x',1,1 FROM unnest($3::text[]) isin`, [bucket, owner.id, isins]);
    };
    const priced = async (isins: string[]) => pool.query(`INSERT INTO instrument_prices(isin,price_eur,priced_at,checked_at) SELECT isin,1,now(),now()-interval '1 hour' FROM unnest($1::text[]) isin ON CONFLICT (isin) DO NOTHING`, [isins]);
    const many = Array.from({ length: 200 }, (_, index) => isinOf('XA', index));
    const manyPriced = Array.from({ length: 100 }, (_, index) => isinOf('XB', index));
    const fewPriced = [isinOf('XC', 1), isinOf('XC', 2)];
    const fewNew = isinOf('XC', 3);
    await hold([...many, ...manyPriced]);
    await hold([...fewPriced, fewNew]);
    await priced([...manyPriced, ...fewPriced]);

    const asked: string[] = [];
    const sources = {
      fetchQuote: async (isin: string) => { asked.push(isin); return { priceEur: '2.00000000', pricedAt: new Date() }; },
      findInstrument: async (isin: string) => { asked.push(isin); return null; },
    };
    expect(await refreshPrices(pool, sources)).toEqual({ updated: 102, failed: 20 });
    for (const isin of [...fewPriced, fewNew]) expect(asked.indexOf(isin), isin).toBeLessThan(8);
    expect(asked.indexOf(fewNew)).toBeGreaterThanOrEqual(0);

    // Un giro troppo lungo si ferma: quello dopo riparte dai prezzi più vecchi.
    asked.length = 0;
    let clock = 0;
    const slow = await refreshPrices(pool, sources, () => { clock += 60_000; return clock; });
    expect(slow.updated + slow.failed).toBe(10);
    await pool.query('DELETE FROM bucket_holdings');
  });

  // The history, the trends and the dashboard were rewritten so their cost no
  // longer grows with the whole history. The original queries stay here as the
  // reference: on the same data the new ones must answer exactly the same.
  it('counts a movement made just after midnight on the 1st, Italian time, in the new month', async () => {
    const owner = await account();
    const bucket = (await pool.query<{ id: string }>(
      `INSERT INTO buckets(user_id,name,type,icon,color,balance_cents,created_at) VALUES($1,'Conto','saving','wallet','#8B5CF6',1500,now()-interval '3 months') RETURNING id`, [owner.id],
    )).rows[0]!.id;
    const move = async (at: string, amount: number, balance: number) => {
      const id = (await pool.query<{ id: string }>(
        `INSERT INTO operations(user_id,kind,occurred_at)
         VALUES($1,'adjustment',(date_trunc('month',now() AT TIME ZONE 'Europe/Rome')+$2::interval) AT TIME ZONE 'Europe/Rome') RETURNING id`, [owner.id, at],
      )).rows[0]!.id;
      await pool.query('INSERT INTO operation_entries(operation_id,bucket_id,amount_cents,balance_after_cents) VALUES($1,$2,$3,$4)', [id, bucket, amount, balance]);
    };
    await move('-10 minutes', 1000, 1000);
    await move('10 minutes', 500, 1500);

    const get = async (url: string) => (await app.inject({ method: 'GET', url, cookies: owner.cookies, remoteAddress: '192.0.2.20' })).json();
    expect((await get('/api/dashboard')).monthlyChangeCents).toBe('500');
    const months = (await get('/api/trends')).months as Array<{ month: string; totalCents: string }>;
    expect(months.slice(-2).map((month) => month.totalCents)).toEqual(['1000', '1500']);
    const thisMonth = (await pool.query(`SELECT to_char(now() AT TIME ZONE 'Europe/Rome','YYYY-MM') AS value`)).rows[0].value;
    expect(months.at(-1)!.month).toBe(thisMonth);
  });

  it('reads history, trends and dashboard exactly like the original queries', async () => {
    const owner = await account();
    const stranger = await account();
    const newBucket = async (userId: string, name: string) => (await pool.query<{ id: string }>(
      `INSERT INTO buckets(user_id,name,type,icon,color,created_at) VALUES($1,$2,'saving','wallet','#8B5CF6','2022-01-01T00:00:00Z') RETURNING id`,
      [userId, name],
    )).rows[0]!.id;
    const buckets = [await newBucket(owner.id, 'Conto'), await newBucket(owner.id, 'Risparmi'), await newBucket(owner.id, 'Contanti')];
    const strangerBucket = await newBucket(stranger.id, 'Altrui');
    await pool.query(`UPDATE buckets SET institution='Fineco' WHERE id=$1`, [buckets[0]]);

    // Instants just before and after midnight in Rome, around a month end, a year end and both daylight saving changes.
    type Move = { at: string; entries: Array<[number, number]> };
    const moves: Move[] = [{ at: '2020-01-01T10:00:00Z', entries: [[0, 1_000_000], [1, 1_000_000], [2, 1_000_000]] }];
    for (const at of [
      '2025-12-31T22:59:59Z', '2025-12-31T23:00:00Z', '2026-02-28T22:59:59Z', '2026-02-28T23:00:00Z',
      '2026-03-31T21:59:59Z', '2026-03-31T22:00:00Z', '2026-10-31T22:59:59Z', '2026-10-31T23:00:00Z',
    ]) moves.push({ at, entries: [[0, 100], [1, 200]] });
    let seed = 7;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let step = 0; step < 150; step += 1) {
      const at = new Date(Date.now() - step * 11 * 86_400_000 - Math.floor(random() * 5) * 3_600_000).toISOString();
      const bucket = Math.floor(random() * 3);
      const amount = 100 + Math.floor(random() * 5000);
      moves.push(random() < 0.5 ? { at, entries: [[bucket, amount]] } : { at, entries: [[bucket, -amount], [(bucket + 1) % 3, amount]] });
    }
    const running = [0, 0, 0];
    for (const move of [...moves].sort((a, b) => a.at.localeCompare(b.at))) {
      const operationId = (await pool.query<{ id: string }>(
        `INSERT INTO operations(user_id,kind,occurred_at) VALUES($1,'adjustment',$2) RETURNING id`, [owner.id, move.at],
      )).rows[0]!.id;
      for (const [bucket, amount] of move.entries) {
        running[bucket]! += amount;
        await pool.query('INSERT INTO operation_entries(operation_id,bucket_id,amount_cents,balance_after_cents) VALUES($1,$2,$3,$4)', [operationId, buckets[bucket], amount, running[bucket]]);
      }
    }
    for (const [index, id] of buckets.entries()) await pool.query('UPDATE buckets SET balance_cents=$1 WHERE id=$2', [running[index], id]);
    // Never listed: an operation without entries, and another account's operation.
    await pool.query(`INSERT INTO operations(user_id,kind,occurred_at) VALUES($1,'adjustment','2026-03-10T10:00:00Z')`, [owner.id]);
    const foreign = (await pool.query<{ id: string }>(`INSERT INTO operations(user_id,kind,occurred_at) VALUES($1,'adjustment','2026-03-11T10:00:00Z') RETURNING id`, [stranger.id])).rows[0]!.id;
    await pool.query('INSERT INTO operation_entries(operation_id,bucket_id,amount_cents,balance_after_cents) VALUES($1,$2,500,500)', [foreign, strangerBucket]);

    const legacyHistory = async (filter: { bucketId?: string; year?: number; month?: number }, limit: number, offset: number) => (await pool.query(
      `SELECT o.id, o.kind, o.note, o.occurred_at AS "occurredAt",
        json_agg(json_build_object('bucketId', b.id, 'bucketName', b.name, 'bucketIcon', b.icon, 'bucketType', b.type,
          'amountCents', e.amount_cents::text, 'balanceAfterCents', e.balance_after_cents::text) ORDER BY e.id) AS entries
       FROM operations o JOIN operation_entries e ON e.operation_id=o.id JOIN buckets b ON b.id=e.bucket_id
       WHERE o.user_id=$1 AND ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM operation_entries x WHERE x.operation_id=o.id AND x.bucket_id=$2))
         AND ($3::integer IS NULL OR EXTRACT(YEAR FROM o.occurred_at AT TIME ZONE 'Europe/Rome') = $3)
         AND ($4::integer IS NULL OR EXTRACT(MONTH FROM o.occurred_at AT TIME ZONE 'Europe/Rome') = $4)
       GROUP BY o.id ORDER BY o.occurred_at DESC, o.id DESC LIMIT $5 OFFSET $6`,
      [owner.id, filter.bucketId ?? null, filter.year ?? null, filter.month ?? null, limit + 1, offset],
    )).rows;
    const history = async (filter: { bucketId?: string; year?: number; month?: number }, limit: number, offset: number) => {
      const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
      for (const [key, value] of Object.entries(filter)) if (value !== undefined) params.set(key, String(value));
      const response = await app.inject({ method: 'GET', url: `/api/operations?${params}`, cookies: owner.cookies, headers: { 'x-forwarded-for': '10.9.9.9' } });
      expect(response.statusCode).toBe(200);
      return response.json() as { operations: unknown[]; hasMore: boolean; availableYears: number[] };
    };

    const filters = [
      {}, { year: 2026 }, { year: 2025 }, { year: 2024 }, { year: 2030 }, { month: 3 }, { month: 12 },
      { year: 2026, month: 2 }, { year: 2026, month: 3 }, { year: 2026, month: 4 }, { year: 2026, month: 10 }, { year: 2026, month: 11 },
      { year: 2025, month: 12 }, { year: 2026, month: 1 }, { bucketId: buckets[1]! }, { bucketId: buckets[2]!, year: 2026 },
    ];
    let compared = 0;
    for (const filter of filters) {
      for (const [limit, offset] of [[100, 0], [100, 100], [7, 0], [7, 7]] as const) {
        const expected = await legacyHistory(filter, limit, offset);
        const actual = await history(filter, limit, offset);
        expect(actual.operations, JSON.stringify({ filter, limit, offset })).toEqual(JSON.parse(JSON.stringify(expected.slice(0, limit))));
        expect(actual.hasMore, JSON.stringify({ filter, limit, offset })).toBe(expected.length > limit);
        compared += expected.length;
      }
    }
    expect(compared).toBeGreaterThan(200);
    // The boundary instants land on the right side of each Rome month.
    const marchRome = (await history({ year: 2026, month: 3 }, 100, 0)).operations as Array<{ occurredAt: string }>;
    expect(marchRome.map((operation) => operation.occurredAt)).toEqual(expect.arrayContaining(['2026-02-28T23:00:00.000Z', '2026-03-31T21:59:59.000Z']));
    expect(marchRome.map((operation) => operation.occurredAt)).not.toContain('2026-03-31T22:00:00.000Z');

    const legacyYears = (await pool.query<{ year: number }>(
      `SELECT DISTINCT EXTRACT(YEAR FROM occurred_at AT TIME ZONE 'Europe/Rome')::integer AS year FROM operations WHERE user_id=$1 ORDER BY year DESC`, [owner.id],
    )).rows.map((row) => row.year);
    expect((await history({}, 5, 0)).availableYears).toEqual(legacyYears);
    expect(legacyYears.length).toBeGreaterThan(2);
    // No operations at all: no years, no rows.
    const empty = await app.inject({ method: 'GET', url: '/api/operations', cookies: (await account()).cookies, headers: { 'x-forwarded-for': '10.9.9.8' } });
    expect(empty.json()).toEqual({ operations: [], hasMore: false, availableYears: [] });

    const legacyTrends = (await pool.query<{ month: string; buckets: unknown[] }>(
      `WITH first_month AS (
         SELECT date_trunc('month', MIN(occurred_at)) AS value FROM operations WHERE user_id=$1
       ), months AS (
         SELECT generate_series(
           GREATEST((SELECT value FROM first_month), date_trunc('month', now()) - interval '120 months'),
           date_trunc('month', now()), interval '1 month'
         ) AS month_start
       )
       SELECT to_char(months.month_start, 'YYYY-MM') AS month,
              COALESCE(json_agg(json_build_object(
                'id', b.id, 'name', b.name, 'type', b.type, 'color', b.color, 'includeInTotal', b.include_in_total, 'inTrends', b.in_trends, 'institution', b.institution, 'archived', b.archived_at IS NOT NULL,
                'balanceCents', (b.balance_cents - COALESCE((
                  SELECT SUM(e.amount_cents) FROM operation_entries e JOIN operations o ON o.id=e.operation_id
                  WHERE e.bucket_id=b.id AND o.user_id=$1 AND o.occurred_at >= months.month_start + interval '1 month'
                ), 0))::text
              ) ORDER BY b.sort_order, b.id) FILTER (WHERE b.id IS NOT NULL), '[]') AS buckets
       FROM months LEFT JOIN buckets b ON b.user_id=$1 AND b.created_at < months.month_start + interval '1 month'
         AND (b.archived_at IS NULL OR b.archived_at >= months.month_start + interval '1 month')
       GROUP BY months.month_start ORDER BY months.month_start`,
      [owner.id],
    )).rows;
    const trends = await app.inject({ method: 'GET', url: '/api/trends', cookies: owner.cookies, headers: { 'x-forwarded-for': '10.9.9.9' } });
    expect(trends.statusCode).toBe(200);
    const months = trends.json().months as Array<{ month: string; buckets: unknown[]; totalCents: string }>;
    expect(months.length).toBeGreaterThan(30);
    expect(months.map(({ month, buckets: rows }) => ({ month, buckets: rows }))).toEqual(JSON.parse(JSON.stringify(legacyTrends)));
    // By id: the three buckets share the same position, so their order is not fixed.
    const institutions = Object.fromEntries((months.at(-1)!.buckets as Array<{ id: string; institution: string | null }>).map((bucket) => [bucket.id, bucket.institution]));
    expect(institutions).toEqual({ [buckets[0]!]: 'Fineco', [buckets[1]!]: null, [buckets[2]!]: null });
    // The last month ends on today's balances.
    expect(months.at(-1)!.totalCents).toBe(String(running.reduce((sum, value) => sum + value, 0)));
    const noHistory = await app.inject({ method: 'GET', url: '/api/trends', cookies: (await account()).cookies, headers: { 'x-forwarded-for': '10.9.9.8' } });
    expect(noHistory.statusCode).toBe(200);

    const legacyMonthly = new Map((await pool.query<{ id: string; change: string }>(
      `SELECT b.id, COALESCE((SELECT SUM(e.amount_cents) FROM operation_entries e JOIN operations o ON o.id=e.operation_id
                              WHERE e.bucket_id=b.id AND o.occurred_at >= date_trunc('month', now())),0)::text AS change
       FROM buckets b WHERE b.user_id=$1 AND b.archived_at IS NULL`, [owner.id],
    )).rows.map((row) => [row.id, row.change]));
    const dashboard = await app.inject({ method: 'GET', url: '/api/dashboard', cookies: owner.cookies, headers: { 'x-forwarded-for': '10.9.9.9' } });
    expect(dashboard.statusCode).toBe(200);
    const rows = dashboard.json().buckets as Array<{ id: string; monthlyChangeCents: string }>;
    expect(rows).toHaveLength(3);
    for (const row of rows) expect(row.monthlyChangeCents, row.id).toBe(legacyMonthly.get(row.id));
  });
});
