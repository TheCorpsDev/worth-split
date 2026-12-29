import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { marketView } from '../../src/domain/marketValue.js';
import { newAccount, richAccount, shiftMonth, thisMonth, type Account } from './richAccount.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const PASSWORD = 'password-di-prova';
// Only the rows of one account: other test files write to the same database meanwhile.
const financialRows: Record<string, string> = {
  users: 'id=$1', operation_entries: 'operation_id IN (SELECT id FROM operations WHERE user_id=$1)', template_items: 'template_id IN (SELECT id FROM templates WHERE user_id=$1)',
  ...Object.fromEntries(['buckets', 'operations', 'templates', 'planned_expenses', 'planned_expense_occurrences', 'planned_expense_payments', 'planned_expense_estimated_total_visibility',
    'institution_checks', 'bucket_valuations', 'bucket_holdings', 'holding_movements', 'user_settings'].map((table) => [table, 'user_id=$1'])),
};

describe.skipIf(!databaseUrl)('agent keys and MCP against a real PostgreSQL', () => {
  let app: FastifyInstance;
  let pool: pg.Pool;
  let rich: Awaited<ReturnType<typeof richAccount>>;
  let key: string;
  let address = 0;
  const ip = () => `10.40.${++address >> 8}.${address & 255}`;

  async function person(role: 'user' | 'admin' = 'user'): Promise<Account> {
    const account = await newAccount(app, pool);
    await pool.query('UPDATE users SET password_hash=$1,role=$2 WHERE id=$3', [await argon2.hash(PASSWORD, { type: argon2.argon2id }), role, account.id]);
    return account;
  }
  async function newKey(account: Account, input: object = {}): Promise<string> {
    const response = await account.send('POST', '/api/agent-keys', { name: 'Claude', password: PASSWORD, ...input });
    expect(response.statusCode).toBe(201);
    return response.json().token;
  }
  const rpc = (token: string, method: string, params: object = {}) => app.inject({
    method: 'POST', url: '/api/mcp', remoteAddress: ip(), headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' }, payload: { jsonrpc: '2.0', id: 1, method, params },
  });
  const opens = async (token: string) => (await rpc(token, 'ping')).statusCode;
  const message = (body: string) => JSON.parse(body.split('\n').find((line) => line.startsWith('data: '))?.slice(6) ?? body);
  async function ask(token: string, name: string, args: object = {}): Promise<any> {
    const response = await rpc(token, 'tools/call', { name, arguments: args });
    expect(response.statusCode, response.body.slice(0, 200)).toBe(200);
    const { result } = message(response.body);
    const text = result.content[0].text;
    return result.isError ? { failed: text } : JSON.parse(text);
  }

  beforeAll(async () => {
    Object.assign(process.env, { DATABASE_URL: databaseUrl, SESSION_SECRET: 'i'.repeat(32), APP_ORIGIN: 'http://localhost:5173', NODE_ENV: 'test', OPERATION_LOG_ENABLED: 'true', ELASTICSEARCH_URL: 'http://127.0.0.1:9' });
    vi.stubGlobal('fetch', async () => { throw new Error('no network in tests'); });
    ({ pool } = await import('../../src/db/pool.js'));
    await (await import('../../src/db/migrate.js')).migrate();
    const { buildApp } = await import('../../src/app.js');
    const { loadConfig } = await import('../../src/config.js');
    app = await buildApp(loadConfig(), { logger: false });
    rich = await richAccount(app, pool);
    await pool.query('UPDATE users SET password_hash=$1 WHERE id=$2', [await argon2.hash(PASSWORD, { type: argon2.argon2id }), rich.id]);
    // Paid to the end ahead of time and never archived, as an old backup can bring it: the app archives it before showing the month.
    await pool.query(
      `WITH plan AS (INSERT INTO planned_expenses(user_id,bucket_id,name,category,amount_cents,amount_mode,frequency,due_rule,start_month,duration_months)
         VALUES($1,$2,'Rata chiusa prima','installment',7700,'fixed','monthly','month',$3::date,3) RETURNING id)
       INSERT INTO planned_expense_occurrences(planned_expense_id,user_id,period,amount_cents,due_date,status,completed_at)
       SELECT id,$1,$4::date,7700,$4::date,'completed',now() FROM plan`,
      [rich.id, rich.buckets.Spese, `${shiftMonth(thisMonth(), -1)}-01`, `${shiftMonth(thisMonth(), 1)}-01`],
    );
    key = await newKey(rich);
  }, 60_000);
  afterAll(async () => { await app?.close(); await pool?.end(); });

  describe('keys', () => {
    it('asks for the password, shows the key once and stores only its digest', async () => {
      const account = await person();
      const wrong = await account.send('POST', '/api/agent-keys', { name: 'Claude', password: 'sbagliata' });
      expect([wrong.statusCode, wrong.json()]).toEqual([400, { error: 'CURRENT_PASSWORD_INVALID' }]);
      const token = await newKey(account, { name: '  Claude Code  ', expiresIn: '90_days' });
      expect(token).toMatch(/^wsp_[\w-]{43}$/);
      const { keys } = (await account.send('GET', '/api/agent-keys')).json();
      expect(keys).toEqual([{ id: expect.any(String), name: 'Claude Code', lastFour: token.slice(-4), createdAt: expect.any(String), expiresAt: expect.any(String), lastUsedAt: null }]);
      expect(Math.round((Date.parse(keys[0].expiresAt) - Date.now()) / 86_400_000)).toBe(90);
      const stored = (await pool.query('SELECT to_jsonb(k)::text AS row FROM agent_keys k WHERE user_id=$1', [account.id])).rows[0].row;
      expect(stored).not.toContain(token);

      expect(await opens(token)).toBe(200);
      expect((await account.send('GET', '/api/agent-keys')).json().keys[0].lastUsedAt).not.toBeNull();
    });

    it('belongs to one account, and is revoked at once', async () => {
      const [owner, other] = [await person(), await person()];
      const token = await newKey(owner);
      const { id } = (await owner.send('GET', '/api/agent-keys')).json().keys[0];
      expect((await other.send('GET', '/api/agent-keys')).json().keys).toEqual([]);
      expect((await other.send('DELETE', `/api/agent-keys/${id}`)).statusCode).toBe(404);
      expect(await opens(token)).toBe(200);
      expect((await owner.send('DELETE', `/api/agent-keys/${id}`)).statusCode).toBe(204);
      expect(await opens(token)).toBe(401);
    });

    it('never exceeds ten, even when they are created together', async () => {
      const { createAgentKey } = await import('../../src/services/agentKeys.js');
      const account = await person();
      const { hash } = (await pool.query('SELECT password_hash AS hash FROM users WHERE id=$1', [account.id])).rows[0];
      const create = async (passwordHash: string) => {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const created = await createAgentKey(client, { userId: account.id, passwordHash, name: 'x', lifetime: 'never' });
          await client.query('COMMIT');
          return typeof created === 'string' ? created : 'created';
        } finally { client.release(); }
      };
      const results = await Promise.all(Array.from({ length: 13 }, () => create(hash)));
      expect(results.filter((result) => result === 'created')).toHaveLength(10);
      expect((await account.send('POST', '/api/agent-keys', { name: 'x', password: PASSWORD })).json()).toEqual({ error: 'AGENT_KEY_LIMIT' });
      // The password was changed between the check and the creation.
      expect(await create('another-hash')).toBe('PASSWORD_CHANGED');
    });

    it('stops working when it expires or the account cannot sign in', async () => {
      const account = await person();
      const token = await newKey(account, { expiresIn: 'never' });
      const states: [string, string][] = [
        [`UPDATE agent_keys SET expires_at=now()-interval '1 second' WHERE user_id=$1`, 'UPDATE agent_keys SET expires_at=NULL WHERE user_id=$1'],
        ['UPDATE users SET is_active=false WHERE id=$1', 'UPDATE users SET is_active=true WHERE id=$1'],
        ['UPDATE users SET must_change_password=true WHERE id=$1', 'UPDATE users SET must_change_password=false WHERE id=$1'],
      ];
      for (const [off, on] of states) {
        await pool.query(off, [account.id]);
        expect(await opens(token), off).toBe(401);
        await pool.query(on, [account.id]);
        expect(await opens(token), on).toBe(200);
      }
    });

    it('opens nothing but the MCP server, which a session does not open', async () => {
      const bearer = { authorization: `Bearer ${key}` };
      for (const [method, url] of [['GET', '/api/dashboard'], ['GET', '/api/agent-keys'], ['POST', '/api/agent-keys'], ['POST', '/api/transfers'], ['GET', '/api/backup/export']] as const) {
        expect((await app.inject({ method, url, headers: bearer, remoteAddress: ip(), ...(method === 'POST' && { payload: {} }) })).statusCode, url).toBe(401);
      }
      const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
      expect((await app.inject({ method: 'POST', url: '/api/mcp', cookies: rich.cookies, remoteAddress: ip(), payload: ping })).statusCode).toBe(401);
      // With both, the key decides whose data it is.
      const other = await person();
      const both = await app.inject({ method: 'POST', url: '/api/mcp', cookies: rich.cookies, remoteAddress: ip(), headers: { authorization: `Bearer ${await newKey(other)}`, accept: 'application/json, text/event-stream' }, payload: { ...ping, method: 'tools/call', params: { name: 'get_overview', arguments: {} } } });
      expect(JSON.parse(message(both.body).result.content[0].text).buckets).toEqual([]);
    });

    it('goes away with the password, however it changes', async () => {
      const { issuePasswordToken } = await import('../../src/services/passwordLinks.js');
      const admin = await person('admin');
      const ways: [string, (account: Account) => Promise<{ statusCode: number }>][] = [
        ['own change', (account) => account.send('POST', '/api/profile/password', { currentPassword: PASSWORD, newPassword: 'un-altra-password' })],
        ['reset link', async (account) => app.inject({ method: 'POST', url: '/api/auth/password-reset', remoteAddress: ip(), payload: { token: await issuePasswordToken(pool as never, account.id, 'reset'), newPassword: 'un-altra-password' } })],
        ['temporary password', (account) => admin.send('POST', `/api/admin/users/${account.id}/reset-password`, { temporaryPassword: 'password-temporanea' })],
        ['new sign-in e-mail', (account) => admin.send('PATCH', `/api/admin/users/${account.id}`, { email: `it-${randomUUID()}@example.it`, firstName: null, lastName: null })],
        ['disabled account', (account) => admin.send('PATCH', `/api/admin/users/${account.id}/status`, { isActive: false })],
      ];
      for (const [way, change] of ways) {
        const account = await person();
        const token = await newKey(account);
        expect((await change(account)).statusCode, way).toBeLessThan(300);
        expect(await opens(token), way).toBe(401);
        expect((await pool.query('SELECT 1 FROM agent_keys WHERE user_id=$1', [account.id])).rowCount, way).toBe(0);
      }
    });
  });

  describe('tools', () => {
    const everyCall: [string, object][] = [
      ['get_overview', {}], ['get_bucket', { bucket: 'spese' }], ['list_planned_expenses', { from: shiftMonth(thisMonth(), -2), months: 6 }], ['search_movements', { limit: 50 }], ['search_movements', { text: 'caldaia' }],
      ['get_trends', { months: 36 }], ['get_trends', { groupBy: 'bucket' }], ['get_goals', {}], ['get_investments', {}], ['get_checks', {}],
      ['simulate', { scenario: { action: 'purchase', amount: '1200' } }], ['simulate', { scenario: { action: 'transfer', from: 'Spese', to: 'ETF', amount: '10' } }],
      ['simulate', { scenario: { action: 'distribution', template: 'Stipendio', amount: '1000' } }], ['simulate', { scenario: { action: 'monthly_saving', bucket: 'Giappone', amountPerMonth: '100' } }],
    ];

    it('are nine, all declared read-only', async () => {
      const { TOOL_NAMES } = await import('../../src/mcp/server.js');
      const { tools } = message((await rpc(key, 'tools/list')).body).result;
      expect(tools.map((tool: { name: string }) => tool.name)).toEqual([...TOOL_NAMES]);
      expect(tools).toHaveLength(9);
      for (const tool of tools) {
        expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
        // Claude refuses a schema that is not a plain object at its root.
        expect([tool.inputSchema.type, tool.inputSchema.oneOf, tool.inputSchema.anyOf]).toEqual(['object', undefined, undefined]);
      }
    });

    it('change nothing, and could not', async () => {
      const contents = async () => Promise.all(Object.entries(financialRows).map(async ([table, mine]) => {
        const { rows } = await pool.query(`SELECT count(*)::int AS rows,md5(string_agg(t::text,'|' ORDER BY t::text)) AS sum FROM ${table} t WHERE ${mine}`, [rich.id]);
        return { table, ...rows[0] };
      }));
      const before = await contents();
      expect(before.filter(({ rows }) => rows === 0)).toEqual([]);
      for (const [name, args] of everyCall) expect(await ask(key, name, args), name).not.toHaveProperty('failed');
      expect(await contents()).toEqual(before);
      const { readOnly } = await import('../../src/mcp/server.js');
      await expect(readOnly((db) => db.query('UPDATE buckets SET balance_cents=0'))).rejects.toMatchObject({ code: '25006' });
      expect(await contents()).toEqual(before);
    });

    it('show each account only its own data', async () => {
      const stranger = await newKey(await person());
      const names = [...Object.keys(rich.buckets), 'Affitto', 'Caldaia', 'Banca Alfa', 'MSCI', 'Stipendio', ...Object.values(rich.buckets)];
      for (const [name, args] of [...everyCall, ['get_bucket', { bucket: rich.buckets.Spese }], ['search_movements', { bucket: rich.buckets.Spese }]] as [string, object][]) {
        const answer = JSON.stringify(await ask(stranger, name, args));
        for (const secret of names) expect(answer, `${name}: ${secret}`).not.toContain(secret);
      }
    });

    it('leave out account references, descriptions, e-mail and keys, also from the logs', async () => {
      await pool.query(`UPDATE buckets SET description='DESCRIZIONE-PRIVATA' WHERE user_id=$1`, [rich.id]);
      await pool.query(`UPDATE planned_expenses SET description='DESCRIZIONE-PRIVATA' WHERE user_id=$1`, [rich.id]);
      const { email } = (await pool.query('SELECT email FROM users WHERE id=$1', [rich.id])).rows[0];
      for (const [name, args] of everyCall) expect(JSON.stringify(await ask(key, name, args)), name).not.toMatch(new RegExp(`REF-SEGRETO|DESCRIZIONE-PRIVATA|${email}|wsp_`));
      const logged = (await pool.query(`SELECT string_agg(document::text,' ') AS text FROM operation_log_outbox WHERE document->>'user_id'=$1 AND document->>'operation' LIKE 'mcp.%'`, [rich.id])).rows[0].text;
      expect(logged).toContain('mcp.search_movements');
      expect(logged).not.toMatch(new RegExp(`caldaia|Giappone|1200|REF-SEGRETO|${key}`, 'i'));
    });

    // Runs before anything opens the planned expenses in the app, which would archive the finished ones.
    it('give the numbers of the app, also with finished plans still to be archived', async () => {
      const overview = await ask(key, 'get_overview');
      const listed = await ask(key, 'list_planned_expenses', { from: shiftMonth(thisMonth(), -2), months: 6 });
      const get = async (url: string) => (await rich.send('GET', url)).json();
      const dashboard = await get('/api/dashboard');
      expect(overview.netWorth.cents).toBe(dashboard.totalCents);
      expect(overview.changeThisMonth.cents).toBe(dashboard.monthlyChangeCents);
      for (const { month, expenses } of listed.months) {
        const shown = (await get(`/api/planned-expenses?month=${month}`)).expenses;
        expect(expenses.map((expense: any) => [expense.name, expense.planned.cents, expense.paid.cents, expense.settled]), month)
          .toEqual(shown.map((expense: any) => [expense.name, expense.amountCents, expense.actualAmountCents, expense.status === 'completed']));
      }
      const current = listed.months.find((month: any) => month.month === thisMonth());
      expect(current.expenses.map((expense: any) => expense.name)).not.toContain('Rata chiusa prima');
      expect(overview.stillToPayThisMonth).toEqual(current.stillToPay);
      expect(BigInt(overview.leftAfterPlanned.cents)).toBe(BigInt(overview.netWorth.cents) - BigInt(current.stillToPay.cents));
    });

    it('give the numbers of the other screens too', async () => {
      // Its own key: the tests here nearly use up the calls allowed per minute.
      const token = await newKey(rich);
      const get = async (url: string) => (await rich.send('GET', url)).json();
      const cents = (money: any) => money && money.cents;
      const sum = (values: string[]) => values.reduce((all, value) => all + BigInt(value), 0n).toString();
      const { buckets } = await get('/api/dashboard');
      const { months } = await get('/api/trends');
      const inTotal = (month: any) => month.buckets.filter((bucket: any) => bucket.includeInTotal);

      const trends = (await ask(token, 'get_trends', { months: 36 })).months;
      expect(trends.map((month: any) => [month.month, month.netWorth.cents])).toEqual(months.map((month: any) => [month.month, month.totalCents]));
      expect(trends.slice(1).map((month: any) => cents(month.change))).toEqual(months.slice(1).map((month: any, index: number) => (BigInt(month.totalCents) - BigInt(months[index].totalCents)).toString()));
      const byInstitution = await ask(token, 'get_trends', { months: 36, groupBy: 'institution' });
      expect(byInstitution.groups.length).toBeGreaterThan(2);
      for (const group of byInstitution.groups) {
        const mine = (month: any) => inTotal(month).filter((bucket: any) => (bucket.institution ?? '(no institution)') === group.name).map((bucket: any) => bucket.balanceCents);
        expect(group.now.cents, group.name).toBe(sum(mine(months.at(-1))));
        // Written as the app writes them: €1.234,56.
        const written = group.balances.map((text: string | null) => (text === null ? null : text.replace(/[€.,]/g, '').replace('−', '-').replace(/^(-?)0+(?=\d)/, '$1')));
        expect(written, group.name).toEqual(months.map((month: any) => (mine(month).length ? sum(mine(month)) : null)));
      }

      const { goals } = await ask(token, 'get_goals');
      const goalBuckets = buckets.filter((bucket: any) => bucket.type === 'goal');
      expect(goals.map((goal: any) => [goal.bucket, goal.balance.cents, goal.target.cents, goal.remaining.cents, goal.percent, goal.date])).toEqual(goalBuckets.map((bucket: any) => {
        const [balance, target] = [BigInt(bucket.balanceCents), BigInt(bucket.goalTargetCents)];
        return [bucket.name, bucket.balanceCents, bucket.goalTargetCents, (target - balance).toString(), Number((balance * 100n) / target), bucket.goalDate];
      }));
      const past = (back: number) => BigInt(months.at(-1 - back).buckets.find((bucket: any) => bucket.name === 'Giappone').balanceCents);
      expect(goals[0].pace).toMatchObject({ completeMonthsConsidered: 3, averagePerMonth: { cents: ((past(1) - past(4)) / 3n).toString() } });

      const investments = await ask(token, 'get_investments');
      const followed = buckets.filter((bucket: any) => bucket.valueTracking !== null);
      expect(investments.buckets.map((item: any) => [item.bucket, item.paidIn.cents, item.marketValue.gain.cents])).toEqual(
        followed.map((bucket: any) => [bucket.name, bucket.balanceCents, (BigInt(marketView(bucket.balanceCents, bucket.marketValue)!.valueCents) - BigInt(bucket.balanceCents)).toString()]));
      const etf = investments.buckets.find((item: any) => item.bucket === 'ETF');
      const { holdings } = await get(`/api/buckets/${rich.buckets.ETF}/holdings`);
      expect(etf.securities.map((item: any) => [item.isin, item.quantity, item.cost.cents, item.value.cents, item.gain.cents])).toEqual(
        holdings.map((item: any) => [item.isin, item.quantity, item.costCents, item.valueCents, (BigInt(item.valueCents) - BigInt(item.costCents) - BigInt(item.cashbackCents)).toString()]));
      expect(etf.notInvestedYet.cents).toBe((BigInt(etf.paidIn.cents) - BigInt(sum(holdings.map((item: any) => item.costCents)))).toString());

      const checks = await ask(token, 'get_checks');
      const { institutions } = await get('/api/institutions');
      expect(checks.institutions.map((item: any) => [item.name, item.inBuckets.cents, cents(item.realBalance), cents(item.difference), item.status])).toEqual(institutions.map((item: any) =>
        [item.name, item.balanceCents, item.actualBalanceCents, item.differenceCents, item.differenceCents === null ? 'never_checked' : item.differenceCents === '0' ? 'matches' : 'differs']));
      expect(new Set(checks.institutions.map((item: any) => item.status))).toEqual(new Set(['never_checked', 'matches', 'differs']));
      expect(checks.bucketsToCheck.map((item: any) => item.bucket)).toEqual(buckets.filter((bucket: any) => bucket.updateReminder?.dueOn).map((bucket: any) => bucket.name));
      // Every expense of the month still to pay is in exactly one list, unless it is due more than a week from now.
      const { expenses } = await get(`/api/planned-expenses?month=${thisMonth()}`);
      const week = new Date(Date.parse(checks.today) + 7 * 86_400_000).toISOString().slice(0, 10);
      const owed = expenses.filter((expense: any) => expense.status === 'open' && expense.includedInEstimatedTotal && BigInt(expense.amountCents) > BigInt(expense.actualAmountCents));
      const names = (list: any[]) => list.map((expense) => expense.name);
      expect(names(checks.anyDayThisMonth)).toEqual(names(owed.filter((expense: any) => expense.dueRule === 'month')));
      expect(names(checks.pastTheirDay)).toEqual(names(owed.filter((expense: any) => expense.dueRule !== 'month' && expense.scheduledDate < checks.today)));
      expect(names(checks.dueSoon.filter((expense: any) => expense.dueOn.startsWith(thisMonth())))).toEqual(names(owed.filter((expense: any) => expense.dueRule !== 'month' && expense.scheduledDate >= checks.today && expense.scheduledDate <= week)));
    });

    it('add up movements by what they were for', async () => {
      const { totals, matching } = await ask(key, 'search_movements', { from: `${thisMonth()}-01` });
      // Rent 650, food 120.50, power 95 corrected to 91.20, phone 12.99 paid and cancelled.
      expect(totals.planned_payment).toMatchObject({ count: 6, paid: { cents: '87849' }, correctedOrCancelled: { cents: '1679' }, netPaid: { cents: '86170' } });
      expect(totals.transfer).toMatchObject({ count: 1, moved: { cents: '30000' } });
      expect(totals.manual_adjustment).toMatchObject({ removed: { cents: '4550' } });
      expect(matching).toBe(Object.values<any>(totals).reduce((sum, row) => sum + row.count, 0));
      const exported = (await rich.send('GET', '/api/operations?limit=100')).json().operations.length;
      expect((await ask(key, 'search_movements', {})).matching).toBe(exported);
      // One side of the transfer only.
      expect((await ask(key, 'search_movements', { bucket: 'emergenza', kind: 'transfer' })).totals).toEqual({ transfer: { count: 1, added: { cents: '0', text: '€0,00' }, removed: { cents: '30000', text: '€300,00' }, net: { cents: '-30000', text: '−€300,00' } } });
      expect((await ask(key, 'search_movements', { text: '0%' })).movements.map((item: any) => item.note)).toEqual(['Caldaia rotta 100%']);
      expect((await ask(key, 'search_movements', { from: '2026-02-01', to: '2026-01-01' })).failed).toContain('INVALID_PERIOD');
      expect((await ask(key, 'search_movements', { limit: 2, offset: 1 })).movements).toHaveLength(2);
    });

    it('count a movement on the Italian day it was made', async () => {
      const account = await person();
      const token = await newKey(account);
      await account.send('POST', '/api/buckets', { name: 'Conto', type: 'spending', icon: 'wallet', color: '#8B5CF6' });
      const { id } = (await account.send('GET', '/api/buckets')).json().buckets[0];
      const { operationId } = (await account.send('POST', `/api/buckets/${id}/adjust`, { mode: 'add', amountCents: '100', idempotencyKey: randomUUID() })).json();
      // Half past midnight on 1 July in Italy, still 30 June in UTC.
      await pool.query(`UPDATE operations SET occurred_at='2026-06-30T22:30:00Z' WHERE id=$1`, [operationId]);
      const matching = async (from: string, to: string) => (await ask(token, 'search_movements', { from, to })).matching;
      expect([await matching('2026-06-01', '2026-06-30'), await matching('2026-07-01', '2026-07-01')]).toEqual([0, 1]);
      expect((await ask(token, 'search_movements', {})).movements[0].at).toBe('2026-07-01 00:30');
    });

    it('simulate without a verdict and with every warning', async () => {
      // Its own key: the tests here nearly use up the calls allowed per minute.
      const token = await newKey(rich);
      const run = (scenario: object, assumedIncome?: object[]) => ask(token, 'simulate', { scenario, ...(assumedIncome && { assumedIncome }) });
      const codes = (answer: any) => answer.warnings.map((warning: any) => `${warning.code} ${warning.bucket ?? ''}`.trim());
      const { buckets } = (await rich.send('GET', '/api/dashboard')).json();
      const cents = (name: string) => BigInt(buckets.find((bucket: any) => bucket.name === name).balanceCents);
      const euros = (value: bigint) => `${value / 100n}.${String(value % 100n).padStart(2, '0')}`;

      const tooMuch = await run({ action: 'purchase', bucket: 'Emergenza', amount: euros(cents('Emergenza') + 1n) });
      expect([tooMuch.possible, codes(tooMuch), tooMuch.warnings[0].missing.cents]).toEqual([false, ['not_enough_money Emergenza', 'protected_bucket Emergenza'], '1']);
      const uncovered = await run({ action: 'purchase', bucket: 'Spese', amount: euros(cents('Spese') - 1n) });
      expect([uncovered.possible, codes(uncovered)]).toEqual([true, ['planned_expenses_uncovered Spese']]);
      // Expected income is counted first, and repeated as an assumption.
      const helped = await run({ action: 'purchase', bucket: 'Emergenza', amount: euros(cents('Emergenza') + 1n) }, [{ bucket: 'emergenza', amount: '0.01' }]);
      expect([helped.possible, helped.assumedIncome]).toEqual([true, [{ bucket: 'Emergenza', amount: { cents: '1', text: '€0,01' } }]]);
      // Out of the total: the net worth drops although no money is spent.
      const outside = await run({ action: 'transfer', from: 'Spese', to: 'Contanti nonna', amount: '10' });
      expect(BigInt(outside.netWorth.before.cents) - BigInt(outside.netWorth.after.cents)).toBe(1000n);
      const split = await run({ action: 'distribution', template: 'stipendio', amount: '1000.01' });
      expect(split.buckets.map((item: any) => [item.bucket, item.change.cents])).toEqual([['Spese', '33330'], ['Giappone', '33331'], ['ETF', '33340']]);
      const fixed = await run({ action: 'distribution', template: 'Tredicesima', amount: '800' });
      expect([fixed.amount.cents, codes(fixed), fixed.warnings[0].amount.cents]).toEqual(['75000', ['money_left_to_assign'], '5000']);
      expect((await run({ action: 'distribution', template: 'Tredicesima', amount: '700' })).warnings).toMatchObject([{ code: 'template_exceeds_amount', amount: { cents: '5000' } }]);
      const open = await run({ action: 'purchase', amount: '1500' });
      expect([open.possible, open.couldCoverIt.map((item: any) => item.bucket)]).toEqual([null, ['Spese', 'Emergenza', 'ETF']]);
      const saving = await run({ action: 'monthly_saving', bucket: 'Emergenza', amountPerMonth: '100', target: '5000', byDate: '2099-01-01' });
      expect(saving).toMatchObject({ monthsNeeded: Number((500000n - cents('Emergenza') + 9999n) / 10000n), inTime: true });

      // What the goal asks for each month is enough, one cent less is not.
      const [goal] = (await ask(token, 'get_goals')).goals;
      const needed = BigInt(goal.neededPerMonth.cents);
      const save = async (perMonth: bigint) => (await run({ action: 'monthly_saving', bucket: goal.bucket, amountPerMonth: euros(perMonth) })).inTime;
      expect([await save(needed), await save(needed - 1n)]).toEqual([true, false]);

      const refused: [object, string][] = [
        [{ action: 'transfer', from: 'Spese', to: 'spese', amount: '1' }, 'SAME_BUCKET'], [{ action: 'distribution' }, 'INVALID_DISTRIBUTION'], [{ action: 'distribution', template: 'Stipendio' }, 'AMOUNT_NEEDED'],
        [{ action: 'distribution', template: 'x', amount: '1' }, 'TEMPLATE_NOT_FOUND'], [{ action: 'monthly_saving', bucket: 'Spese', amountPerMonth: '1' }, 'TARGET_NEEDED'], [{ action: 'purchase', bucket: 'x', amount: '1' }, 'BUCKET_NOT_FOUND'],
      ];
      for (const [scenario, code] of refused) expect((await run(scenario)).failed, code).toContain(code);
      for (const amount of ['0', '1,50', '1.505', '-5', 'mille']) expect((await run({ action: 'purchase', amount })).failed, amount).toContain('Input validation error');
    });

    it('speak the language of the account', async () => {
      await pool.query(`UPDATE user_settings SET locale='en-GB' WHERE user_id=$1`, [rich.id]);
      expect((await ask(key, 'get_overview')).netWorth.text).toMatch(/^€\d,\d{3}\.\d{2}$/);
      await pool.query(`UPDATE user_settings SET locale='it-IT' WHERE user_id=$1`, [rich.id]);
    });
  });
});
