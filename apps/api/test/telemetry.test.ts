import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));
vi.mock('../src/db/pool.js', () => ({ pool: { query: queryMock, connect: async () => ({ query: queryMock, release: () => undefined }) } }));

import { buildApp } from '../src/app.js';
import { drainSlowQueries, observeQuery, statementName } from '../src/db/slowQueries.js';
import { operationFor, OperationLogPublisher, resolveOperationLogConfig } from '../src/observability/operationLogging.js';
import { recordStart } from '../src/observability/systemSnapshot.js';
import { buildTelemetryDocument, type TelemetryDataset, type TelemetryFields } from '../src/observability/telemetry.js';
import { MailBudgetExceededError, withMailTelemetry, type MailMessage } from '../src/services/mailer.js';
import { fetchQuote, findInstrument } from '../src/services/marketPrices.js';
import { recordPriceSources } from '../src/services/priceSourceStats.js';

type Recorded = TelemetryFields & { dataset: TelemetryDataset };
function recorder() {
  const events: Recorded[] = [];
  return { events, telemetry: { record: (dataset: TelemetryDataset, fields: TelemetryFields) => { events.push({ dataset, ...fields }); } } };
}
const config = {
  NODE_ENV: 'test' as const, DATABASE_URL: 'postgres://test', SESSION_SECRET: 'a'.repeat(32), APP_ORIGIN: 'https://app.example.it', API_PORT: 3000,
  SESSION_DAYS: 30, COOKIE_SECURE: true, TRUST_PROXY: 'loopback', OPERATION_LOG_ENABLED: true, ELASTICSEARCH_URL: 'http://127.0.0.1:9',
};
const sourceDir = join(import.meta.dirname, '../src');
const sourceFiles = readdirSync(sourceDir, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.ts')).map((name) => join(sourceDir, name));
/** I documenti messi in coda, letti dalle INSERT nell'outbox. */
const queued = () => queryMock.mock.calls.filter(([sql]) => String(sql).startsWith('INSERT INTO operation_log_outbox')).map(([, values]) => JSON.parse(values[0]) as Record<string, unknown>);

beforeEach(() => { queryMock.mockReset(); queryMock.mockResolvedValue({ rows: [], rowCount: 0 }); });

describe('operation names', () => {
  it('gives a name to every route of the app', async () => {
    const unnamed: string[] = [];
    let found = 0;
    const app = await buildApp({ ...config, OPERATION_LOG_ENABLED: false }, { logger: false });
    for (const file of sourceFiles) {
      for (const [, method, url] of readFileSync(file, 'utf8').matchAll(/\b\w+\.(get|post|put|patch|delete)\('(\/api\/[^']+)'/g)) {
        found += 1;
        expect(app.hasRoute({ method: method!.toUpperCase() as 'GET', url: url! })).toBe(true);
        if (operationFor(method!.toUpperCase(), url)?.endsWith('.unknown')) unnamed.push(`${method} ${url}`);
      }
    }
    expect(found).toBeGreaterThan(60);
    expect(unnamed).toEqual([]);
    expect(operationFor('POST', '/api/client-errors')).toBeNull();
    await app.close();
  });
});

describe('telemetry events', () => {
  it('drops any text that is not an identifier, so names and addresses cannot get in', () => {
    const document = buildTelemetryDocument('mail', { operation: 'mail.send', status: 'failed', error_code: '550 anna@example.it rejected', error_class: 'Error', mail_kind: 'invite', duration_ms: Number.NaN });
    expect(document).toMatchObject({ event_dataset: 'worth-split.mail', type: 'event', operation: 'mail.send', error_class: 'Error', error_code: null, duration_ms: null });
    expect(JSON.stringify(document)).not.toContain('example.it');
  });

  it('writes the events still on their way before closing', async () => {
    let release = () => {};
    const database = { query: vi.fn((sql: string) => sql.startsWith('INSERT') ? new Promise<{ rows: [] }>((resolve) => { release = () => resolve({ rows: [] }); }) : Promise.resolve({ rows: [] })) };
    const publisher = new OperationLogPublisher(resolveOperationLogConfig(config as never), database as never, vi.fn().mockRejectedValue(new Error('offline')));
    publisher.enqueueInBackground(buildTelemetryDocument('system', { operation: 'api.stop', status: 'success' }));
    let closed = false;
    const stop = publisher.stop().then(() => { closed = true; });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(closed).toBe(false);
    release();
    await stop;
    expect(closed).toBe(true);
  });

  it('survives a database that refuses the event', async () => {
    const publisher = new OperationLogPublisher(resolveOperationLogConfig(config as never), { query: vi.fn().mockRejectedValue(new Error('down')) } as never, vi.fn().mockRejectedValue(new Error('offline')));
    publisher.enqueueInBackground(buildTelemetryDocument('job', { operation: 'job.prices', status: 'success' }));
    await expect(publisher.stop()).resolves.toBeUndefined();
  });
});

describe('e-mail events', () => {
  const mail: MailMessage = { kind: 'balance_reminder', to: 'anna@example.it', subject: 'È ora di aggiornare Conto segreto', text: 't', html: 'h' };

  it('records the kind and the outcome, never recipient or subject', async () => {
    const { events, telemetry } = recorder();
    await withMailTelemetry({ enabled: true, send: async () => {} }, telemetry).send(mail);
    const refused = Object.assign(new Error('535 anna@example.it'), { code: 'EAUTH' });
    await expect(withMailTelemetry({ enabled: true, send: async () => { throw refused; } }, telemetry).send(mail)).rejects.toBe(refused);
    await expect(withMailTelemetry({ enabled: true, send: async () => { throw new MailBudgetExceededError('x'); } }, telemetry).send(mail)).rejects.toBeInstanceOf(MailBudgetExceededError);
    expect(events.map(({ status, mail_kind, error_code }) => [status, mail_kind, error_code])).toEqual([
      ['success', 'balance_reminder', undefined], ['failed', 'balance_reminder', 'EAUTH'], ['failed', 'balance_reminder', 'BUDGET_EXCEEDED'],
    ]);
    expect(JSON.stringify(events)).not.toMatch(/anna|segreto/);
  });
});

describe('price source events', () => {
  const answer = (body: string, status = 200) => vi.fn(async () => new Response(body, { status })) as unknown as typeof fetch;
  const outcomes = () => { const { events, telemetry } = recorder(); recordPriceSources(telemetry); return events; };
  beforeEach(() => { outcomes(); });

  it('tells a security the exchange does not list from a source that fails', async () => {
    expect(await fetchQuote('IE00B4L5Y983', null, answer(''))).toBeNull();
    expect(outcomes()).toMatchObject([{ price_source: 'frankfurt', outcome: 'no_price', status: 'success', error_code: null }]);
    expect(await fetchQuote('IE00B4L5Y983', null, answer('blocked', 403))).toBeNull();
    expect(outcomes()).toMatchObject([{ price_source: 'frankfurt', outcome: 'error', status: 'failed', error_code: 'HTTP_403' }]);
    expect(await fetchQuote('IE00B4L5Y983', null, answer('<html>'))).toBeNull();
    expect(outcomes()).toMatchObject([{ error_code: 'INVALID_RESPONSE' }]);
    expect(await fetchQuote('IE00B4L5Y983', null, vi.fn().mockRejectedValue(new DOMException('late', 'TimeoutError')) as unknown as typeof fetch)).toBeNull();
    expect(outcomes()).toMatchObject([{ error_code: 'TIMEOUT' }]);
  });

  it('never tells which securities were asked, nor how many', async () => {
    for (const isin of ['IE00B4L5Y983', 'US0378331005', 'FR0000120271']) await findInstrument(isin, answer('down', 503));
    const events = outcomes();
    expect(events.map(({ price_source }) => price_source).sort()).toEqual(['frankfurt', 'yahoo']);
    expect(JSON.stringify(events)).not.toMatch(/IE00|US03|FR00|occurrences/);
    expect(outcomes()).toEqual([]);
  });
});

describe('slow queries', () => {
  beforeEach(() => { drainSlowQueries(); });

  it('names a statement by command and first table, without its values', () => {
    expect(statementName('SELECT id FROM buckets b JOIN users u ON true')).toBe('select.buckets');
    expect(statementName({ text: 'INSERT INTO operations(note) VALUES($1)', values: ['affitto'] })).toBe('insert.operations');
    expect(statementName('COMMIT')).toBe('commit');
    expect(statementName(undefined)).toBe('unknown');
  });

  it('keeps only the slow ones, together, until they are read', () => {
    observeQuery('SELECT 1 FROM buckets', 20);
    observeQuery('SELECT 1 FROM buckets', 600);
    observeQuery('SELECT 2 FROM buckets', 900);
    expect(drainSlowQueries()).toEqual([{ statement: 'select.buckets', occurrences: 2, maxMs: 900 }]);
    expect(drainSlowQueries()).toEqual([]);
  });
});

describe('start of the API', () => {
  it.each([[[], 'first'], [[{ operation: 'api.stop' }], 'clean'], [[{ operation: 'system.snapshot' }], 'interrupted'], [[{ operation: 'api.start' }], 'interrupted']])('after %j is %s', async (rows, outcome) => {
    const { events, telemetry } = recorder();
    await recordStart({ db: { query: vi.fn().mockResolvedValue({ rows }) } as never, telemetry, version: 'abc1234' });
    expect(events).toEqual([{ dataset: 'system', operation: 'api.start', status: 'success', outcome, app_version: 'abc1234' }]);
  });
});

describe('errors reported by the client', () => {
  const report = { kind: 'render', name: 'TypeError', route: '/bucket/:id/valore', location: 'index-abc.js:1:200', version: 'abc1234' };
  const session = { rows: [{ userId: '00000000-0000-4000-8000-000000000001', role: 'user', mustChangePassword: false }], rowCount: 1 };
  const send = async (payload: object, signedIn = true) => {
    queryMock.mockImplementation(async (sql: string) => signedIn && sql.includes('FROM sessions s JOIN users u') ? session : { rows: [], rowCount: 0 });
    const app = await buildApp(config, { logger: false });
    const response = await app.inject({ method: 'POST', url: '/api/client-errors', cookies: { worth_session: 'token' }, payload });
    await app.close();
    return response.statusCode;
  };

  it('are recorded once, without the user', async () => {
    expect(await send(report)).toBe(204);
    expect(queued()).toHaveLength(1);
    expect(queued()[0]).toMatchObject({ event_dataset: 'worth-split.client', service_name: 'worth-split-web', client_route: '/bucket/:id/valore', client_error_kind: 'render', error_class: 'TypeError', app_version: 'abc1234' });
    expect(queued()[0]).not.toHaveProperty('user_id');
  });

  it('are refused without a session or with anything that could carry data', async () => {
    expect(await send(report, false)).toBe(401);
    for (const change of [{ message: 'Saldo 1.234,00 €' }, { route: '/storico?q=affitto' }, { route: '/bucket/00000000-0000-4000-8000-0000000000aa' }, { name: 'Conto di Anna' }, { location: 'https://x/y.js:1:2' }]) {
      expect(await send({ ...report, ...change })).toBe(400);
    }
    expect(queued()).toEqual([]);
  });
});

it('keeps the PostgreSQL code of an internal error, never its message', async () => {
  queryMock.mockImplementation(async (sql: string) => {
    if (String(sql).includes('operation_log_outbox')) return { rows: [] };
    throw Object.assign(new Error('canceling statement: Conto di Anna'), { code: '57014' });
  });
  const app = await buildApp(config, { logger: false });
  expect((await app.inject({ method: 'GET', url: '/api/dashboard', cookies: { worth_session: 'token' } })).statusCode).toBe(500);
  await app.close();
  expect(queued()[0]).toMatchObject({ operation: 'dashboard.read', http_status: 500, error_code: 'INTERNAL_ERROR', sql_state: '57014' });
  expect(JSON.stringify(queued())).not.toContain('Anna');
});
