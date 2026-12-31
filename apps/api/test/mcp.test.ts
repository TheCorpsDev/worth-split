import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { poolQueryMock, clientQueryMock } = vi.hoisted(() => ({ poolQueryMock: vi.fn(), clientQueryMock: vi.fn() }));
vi.mock('../src/db/pool.js', () => ({ pool: { query: poolQueryMock, connect: async () => ({ query: clientQueryMock, release: () => undefined }) } }));

import { centsFromEuros, euroText } from '../src/domain/euro.js';
import { goalProgress, savingPlan } from '../src/domain/goal.js';
import { recentPace } from '../src/mcp/tools/progress.js';
import { buildOperationDocument, operationFor } from '../src/observability/operationLogging.js';
import { agentCallLimitOptions, registerMcpRoute } from '../src/routes/mcp.js';
import { agentKeyCreatedEmail } from '../src/services/agentKeys.js';

const token = `wsp_${'k'.repeat(43)}`;
const agent = { keyId: '00000000-0000-4000-8000-00000000000a', userId: '00000000-0000-4000-8000-000000000001', role: 'user', locale: 'it-IT', unseen: false };
const tools: [string, object][] = [
  ['get_overview', {}], ['get_goals', {}], ['get_investments', {}], ['get_checks', {}], ['get_trends', { groupBy: 'type' }],
  ['list_planned_expenses', { months: 12 }], ['search_movements', { text: 'cena' }], ['simulate', { scenario: { action: 'purchase', amount: '10' } }],
];

describe('MCP route', () => {
  let app: FastifyInstance;
  let documents: ReturnType<typeof buildOperationDocument>[];
  beforeEach(async () => {
    poolQueryMock.mockReset().mockResolvedValue({ rows: [agent], rowCount: 1 });
    clientQueryMock.mockReset().mockResolvedValue({ rows: [], rowCount: 0 });
    documents = [];
    app = Fastify();
    for (const [name, value] of [['userId', ''], ['userRole', 'user'], ['locale', 'it-IT']] as const) app.decorateRequest(name, value);
    app.addHook('onSend', async (request, reply, payload) => { documents.push(buildOperationDocument(request, reply.statusCode)); return payload; });
    registerMcpRoute(app);
    await app.ready();
  });
  afterEach(() => app.close());

  const send = (payload: object, headers: Record<string, string> = { authorization: `Bearer ${token}` }) =>
    app.inject({ method: 'POST', url: '/api/mcp', headers: { accept: 'application/json, text/event-stream', ...headers }, payload });
  const call = (name: string, args: object) => send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });

  it('takes a personal key and nothing else', async () => {
    const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
    const refused: Record<string, string>[] = [{}, { cookie: 'worth_session=valid' }, { authorization: token }, { authorization: 'Bearer wsp_short' }, { authorization: `Basic ${token}` }, { authorization: `Bearer ${token}x` }];
    for (const headers of refused) expect((await send(list, headers)).statusCode, JSON.stringify(headers)).toBe(401);
    // Not even a query for something that cannot be a key.
    expect(poolQueryMock).not.toHaveBeenCalled();
    expect((await send(list)).statusCode).toBe(200);
    poolQueryMock.mockResolvedValue({ rows: [], rowCount: 0 });
    const unknown = await send(list);
    expect([unknown.statusCode, unknown.headers['www-authenticate']]).toEqual([401, 'Bearer realm="worth-split"']);
    expect((await call('get_overview', {})).statusCode).toBe(401);
    expect(clientQueryMock).not.toHaveBeenCalled();
  });

  it.each(tools)('%s only reads, in a read-only transaction', async (name, args) => {
    const response = await call(name, args);
    expect(response.body).not.toContain('isError');
    const statements = clientQueryMock.mock.calls.map(([sql]) => String(sql).trim());
    expect(statements[0]).toBe('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    expect(statements.at(-1)).toBe('COMMIT');
    expect(statements.slice(2, -1).filter((sql) => !/^(SELECT|WITH)\b/.test(sql))).toEqual([]);
    expect(documents).toMatchObject([{ operation: `mcp.${name}`, type: 'query', status: 'success', outcome: 'ok', user_id: agent.userId }]);
  });

  it('records what went wrong without what was asked', async () => {
    await call('simulate', { scenario: { action: 'purchase', amount: 12.5 } });
    await call('get_bucket', { bucket: 'Conto segreto' });
    await call('drop_everything', {});
    clientQueryMock.mockImplementation(async (sql: string) => { if (sql.includes('FROM buckets')) throw new Error('row with 1.234,56 of Conto segreto'); return { rows: [] }; });
    const failed = await call('get_overview', {});
    expect(documents.map((document) => [document!.operation, document!.outcome])).toEqual([
      ['mcp.simulate', 'rejected'], ['mcp.get_bucket', 'bucket_not_found'], ['mcp.unknown_tool', 'rejected'], ['mcp.get_overview', 'internal_error'],
    ]);
    expect(JSON.stringify(documents)).not.toMatch(/segreto|12\.5|1\.234|drop_everything|wsp_/);
    expect(failed.body).toContain('INTERNAL_ERROR');
    expect(failed.body).not.toContain('segreto');
    expect(clientQueryMock.mock.calls.at(-1)).toEqual(['ROLLBACK']);
  });

  it('counts every message against the key, and refuses many in one', async () => {
    const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
    const batch = await send([ping, ping]);
    expect([batch.statusCode, batch.json().error.code]).toEqual([400, -32600]);
    for (let sent = 1; sent < agentCallLimitOptions.max; sent += 1) expect((await send(ping)).statusCode).toBe(200);
    const refused = await send(ping);
    expect([refused.statusCode, refused.json().error]).toEqual([429, 'RATE_LIMITED']);
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    expect((await call('get_overview', {})).statusCode).toBe(429);
    expect(clientQueryMock).not.toHaveBeenCalled();
  });

  it('keeps no stream open, and does not log the clients that ask for one', async () => {
    for (const method of ['GET', 'DELETE'] as const) expect((await app.inject({ method, url: '/api/mcp', headers: { authorization: `Bearer ${token}` } })).statusCode).toBe(405);
    expect(documents).toEqual([null, null]);
    expect(operationFor('POST', '/api/mcp')).toBe('mcp.protocol');
  });
});

describe('amounts for an assistant', () => {
  it('writes them like the app, without floating point', () => {
    expect(['4823050', '900719925474099312', '-4500', '5', '0', '100000'].map((cents) => euroText(BigInt(cents), 'it-IT'))).toEqual(['€48.230,50', '€9.007.199.254.740.993,12', '−€45,00', '€0,05', '€0,00', '€1.000,00']);
    expect(euroText(-123456789n, 'en-GB')).toBe('−€1,234,567.89');
  });
  it('reads euros exactly', () => {
    expect(['1200', '49.9', '49.90', '0.05', '999999999999.99'].map(centsFromEuros)).toEqual([120000n, 4990n, 4990n, 5n, 99999999999999n]);
  });
});

describe('a monthly saving towards a goal', () => {
  const plan = (perMonth: bigint, byDate: string | null = '2027-09-28') => savingPlan(110_050n, 300_000n, perMonth, byDate, '2026-12-29');
  it('arrives in time with exactly what the goal says is needed', () => {
    expect(goalProgress(110_050n, 300_000n, '2027-09-28', '2026-12-29').monthlyCents).toBe(21_106n);
    expect(plan(21_106n)).toEqual({ monthsNeeded: 9, reachedAround: '2027-09', balanceByDateCents: 300_004n, inTime: true });
    expect(plan(21_105n)).toEqual({ monthsNeeded: 10, reachedAround: '2027-10', balanceByDateCents: 299_995n, inTime: false });
    expect(plan(15_000n)).toEqual({ monthsNeeded: 13, reachedAround: '2028-01', balanceByDateCents: 245_050n, inTime: false });
  });
  it('never contradicts the goal, whatever the two days', () => {
    for (let start = 0; start < 366; start += 5) {
      for (let length = 0; length < 800; length += 7) {
        const [today, date] = [start, start + length].map((day) => new Date(Date.UTC(2027, 0, 1 + day)).toISOString().slice(0, 10)) as [string, string];
        const needed = goalProgress(0n, 100_003n, date, today).monthlyCents!;
        const enough = savingPlan(0n, 100_003n, needed, date, today);
        expect([enough.inTime, enough.reachedAround! <= date.slice(0, 7)], `${today} ${date}`).toEqual([true, true]);
        expect(savingPlan(0n, 100_003n, needed - 1n, date, today).inTime, `${today} ${date}`).toBe(false);
      }
    }
  });
  it('knows a missing date, a past one, a reached goal and a pace that leads nowhere', () => {
    expect(plan(100_000n, null)).toEqual({ monthsNeeded: 2, reachedAround: '2027-02', balanceByDateCents: null, inTime: null });
    expect(plan(100_000n, '2026-12-01')).toEqual({ monthsNeeded: 2, reachedAround: '2027-02', balanceByDateCents: null, inTime: false });
    expect(savingPlan(5n, 5n, 1n, '2027-09-28', '2026-12-29')).toMatchObject({ monthsNeeded: 0, inTime: true });
    for (const pace of [0n, -500n, 1n]) expect(plan(pace)).toMatchObject({ monthsNeeded: null, reachedAround: null, inTime: false });
  });
});

it('measures the pace on complete months only', () => {
  const month = (name: string, balanceCents?: string) => ({ month: name, totalCents: '0', buckets: balanceCents === undefined ? [] : [{ id: 'g', name: 'g', type: 'goal' as const, color: '', includeInTotal: true, inTrends: true, institution: null, archived: false, balanceCents }] });
  const year = [month('2026-08', '1000'), month('2026-09', '2000'), month('2026-10', '2500'), month('2026-11', '4001'), month('2026-12', '99999')];
  expect(recentPace(year, 'g', '2026-12')).toEqual({ months: 3, perMonth: 1000n });
  // Born in October with 2500 in it: two complete months, starting from nothing.
  expect(recentPace([month('2026-09'), ...year.slice(2)], 'g', '2026-12')).toEqual({ months: 2, perMonth: 2000n });
  expect(recentPace(year.slice(3), 'g', '2026-11')).toBeNull();
  expect(recentPace(year.slice(4), 'g', '2026-12')).toBeNull();
});

it('warns about a new key without repeating it', () => {
  const mail = agentKeyCreatedEmail({ email: 'a@example.it', firstName: 'Ada', locale: 'it-IT' }, 'Claude <b>', new Date('2026-12-29T12:40:00Z'));
  expect(mail).toMatchObject({ kind: 'agent_key_created', to: 'a@example.it', subject: 'Nuova chiave per un assistente AI — Worth Split' });
  expect(mail.text).toContain('29 dicembre 2026');
  expect(mail.html).not.toContain('<b>');
  expect(agentKeyCreatedEmail({ email: 'a@example.it', firstName: null, locale: 'en-GB' }, 'Claude').text).toContain('change your password');
});
