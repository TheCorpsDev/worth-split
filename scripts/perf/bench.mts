/**
 * Benchmark di tutte le rotte dell'API contro il database di prova.
 *
 * Il server gira in-process (Fastify `inject`): si misura il tempo lato server
 * (hook, autenticazione, query, serializzazione), non la rete. I rate limit
 * (per IP, per utente) vengono aggirati dal solo benchmark senza toccare il
 * codice dell'app: X-Forwarded-For casuale ad ogni richiesta e limite di
 * scrittura per utente alzato dall'oggetto di opzioni esportato.
 *
 *   PERF_DATABASE_URL=postgres://perf:perf@127.0.0.1:55433/perf \
 *     npx tsx scripts/perf/bench.ts --session=sessions.json --tier=10k --log=on --out=out.json
 *
 * Ogni richiesta con stato diverso da quello atteso NON entra nelle statistiche
 * (un 429 o un 500 invaliderebbe il campione) e viene riportata a parte.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const [key, value] = arg.replace(/^--/, '').split('=');
  return [key, value ?? 'true'];
}));
const url = process.env.PERF_DATABASE_URL;
if (!url || !/127\.0\.0\.1:55433|localhost:55433/.test(url)) throw new Error('PERF_DATABASE_URL deve puntare al database di prova (porta 55433).');

process.env.DATABASE_URL = url;
process.env.SESSION_SECRET ??= 'perf-perf-perf-perf-perf-perf-perf-perf';
process.env.APP_ORIGIN ??= 'http://localhost:5173';
process.env.NODE_ENV = 'production';
process.env.COOKIE_SECURE = 'false';
// Con il log operazioni acceso ogni risposta scrive una riga nell'outbox (Elasticsearch non esiste: resta lì).
process.env.OPERATION_LOG_ENABLED = args.log === 'off' ? 'false' : 'true';
process.env.ELASTICSEARCH_URL = 'http://127.0.0.1:1';
process.env.OPERATION_LOG_FLUSH_INTERVAL_MS = '60000';

const { loadConfig } = await import('../../apps/api/src/config.js');
const { buildApp } = await import('../../apps/api/src/app.js');
const { pool } = await import('../../apps/api/src/db/pool.js');
const { userWriteLimitOptions } = await import('../../apps/api/src/auth.js');
userWriteLimitOptions.max = 1_000_000_000;

type Session = { id: string; email: string; token: string };
const sessionFile = JSON.parse(readFileSync(String(args.session), 'utf8')) as { sessions: { admin: Session; heavy: Session; throwaway: Session; background: Session[] }; stats: unknown };
const { admin, heavy, throwaway, background } = sessionFile.sessions;
const iterations = Number(args.iterations ?? 40);
const budgetMs = Number(args['route-budget-ms'] ?? 25_000);
const tier = String(args.tier ?? 'tier');

const app = await buildApp(loadConfig(), { logger: false });
await app.ready();

const randomIp = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}`;
async function call(session: Session | null, method: string, path: string, payload?: unknown) {
  const started = performance.now();
  const response = await app.inject({
    method: method as 'GET', url: path, payload: payload as object | undefined,
    headers: { 'x-forwarded-for': randomIp(), ...(session ? { cookie: `worth_session=${session.token}` } : {}) },
  });
  return { ms: performance.now() - started, status: response.statusCode, bytes: response.rawPayload.length, body: response.body };
}

const percentile = (sorted: number[], p: number) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]! : NaN;
const round = (value: number) => Math.round(value * 100) / 100;

type RouteResult = {
  name: string; n: number; p50: number; p95: number; min: number; max: number; mean: number; bytes: number;
  statuses: Record<string, number>; dbMsPerRequest: number | null; queriesPerRequest: number | null; topQuery: string | null; rssMb: number; note?: string;
};
const results: RouteResult[] = [];

async function statementStats(): Promise<{ totalMs: number; calls: number; top: string | null }> {
  const rows = (await pool.query<{ query: string; calls: string; total: number }>(
    `SELECT query,calls::text,total_exec_time AS total FROM pg_stat_statements
     WHERE dbid=(SELECT oid FROM pg_database WHERE datname=current_database()) AND query NOT LIKE '%pg_stat_statements%' AND query NOT LIKE 'SELECT 1%'
     ORDER BY total_exec_time DESC`,
  )).rows;
  return {
    totalMs: rows.reduce((sum, row) => sum + row.total, 0),
    calls: rows.reduce((sum, row) => sum + Number(row.calls), 0),
    top: rows[0] ? rows[0].query.replace(/\s+/g, ' ').slice(0, 160) : null,
  };
}

/**
 * Misura una rotta: scalda, poi ripete finché raggiunge `iterations` campioni o il budget di tempo
 * (con almeno 3 campioni). `expected` elenca gli stati validi; gli altri vengono contati a parte.
 */
async function measure(name: string, run: (index: number) => Promise<{ ms: number; status: number; bytes: number; body?: string }>, options: { expected?: number[]; iterations?: number; warmup?: number; setup?: (index: number) => Promise<void> } = {}) {
  const expected = options.expected ?? [200, 201, 204];
  const target = options.iterations ?? iterations;
  const samples: number[] = [];
  const statuses: Record<string, number> = {};
  let bytes = 0;
  let badSample = '';
  for (let warm = 0; warm < (options.warmup ?? 2); warm += 1) {
    if (options.setup) await options.setup(-1 - warm);
    await run(-1 - warm).catch(() => undefined);
  }
  await pool.query('SELECT pg_stat_statements_reset()');
  const started = performance.now();
  for (let index = 0; samples.length < target; index += 1) {
    if (options.setup) await options.setup(index);
    let outcome: { ms: number; status: number; bytes: number; body?: string };
    try { outcome = await run(index); } catch (error) { outcome = { ms: 0, status: -1, bytes: 0 }; statuses.exception = (statuses.exception ?? 0) + 1; console.error(`  ${name}:`, (error as Error).message); }
    statuses[outcome.status] = (statuses[outcome.status] ?? 0) + 1;
    if (expected.includes(outcome.status)) { samples.push(outcome.ms); bytes = outcome.bytes; }
    else if (!badSample && outcome.body) badSample = outcome.body.slice(0, 120);
    if (index > target * 3) break;
    if (performance.now() - started > budgetMs && samples.length >= 3) break;
    if (outcome.status >= 500 && index >= 2) break;
  }
  const stats = await statementStats();
  const sorted = [...samples].sort((a, b) => a - b);
  const n = samples.length;
  const result: RouteResult = {
    name, n, p50: round(percentile(sorted, 50)), p95: round(percentile(sorted, 95)), min: round(sorted[0] ?? NaN), max: round(sorted[n - 1] ?? NaN),
    mean: round(samples.reduce((sum, value) => sum + value, 0) / (n || 1)), bytes, statuses,
    dbMsPerRequest: n ? round(stats.totalMs / Math.max(1, Object.values(statuses).reduce((a, b) => a + b, 0))) : null,
    queriesPerRequest: n ? round(stats.calls / Math.max(1, Object.values(statuses).reduce((a, b) => a + b, 0))) : null,
    topQuery: stats.top, rssMb: Math.round(process.memoryUsage().rss / 1048576),
  };
  if (badSample && Object.keys(statuses).some((status) => !expected.includes(Number(status)))) result.note = `risposta inattesa: ${badSample}`;
  results.push(result);
  const flag = n === 0 ? '  <-- NESSUN CAMPIONE VALIDO' : '';
  console.error(`${name.padEnd(44)} n=${String(n).padStart(3)}  p50=${String(result.p50).padStart(9)}ms  p95=${String(result.p95).padStart(9)}ms  db=${result.dbMsPerRequest}ms/req  q=${result.queriesPerRequest}  ${(bytes / 1024).toFixed(1)}KB  ${JSON.stringify(statuses)}${flag}${result.note ? '  ' + result.note : ''}`);
  return result;
}

const get = (name: string, session: Session, path: string, options: Parameters<typeof measure>[2] = {}) =>
  measure(name, () => call(session, 'GET', path), options);

// ---------- contesto: identificativi reali dell'utente pesante ----------
const buckets = (await pool.query<{ id: string }>('SELECT id FROM buckets WHERE user_id=$1 AND archived_at IS NULL ORDER BY sort_order', [heavy.id])).rows.map((row) => row.id);
const operationCount = Number((await pool.query('SELECT COUNT(*) FROM operations WHERE user_id=$1', [heavy.id])).rows[0].count);
const now = new Date();
const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
const monthsAgo = (count: number) => { const date = new Date(now.getFullYear(), now.getMonth() - count, 1); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`; };
const oldYear = now.getFullYear() - 2;
const midBucket = buckets[Math.floor(buckets.length / 2)]!;
console.error(`\n=== tier ${tier} | log operazioni ${process.env.OPERATION_LOG_ENABLED === 'true' ? 'ON' : 'OFF'} | ${operationCount} operazioni, ${buckets.length} bucket ===`);

// ---------- 1. letture ----------
console.error('\n-- letture');
await get('GET /health', heavy, '/health');
await get('GET /api/auth/me', heavy, '/api/auth/me');
await get('GET /api/dashboard', heavy, '/api/dashboard');
await get('GET /api/buckets', heavy, '/api/buckets');
await get('GET /api/institutions', heavy, '/api/institutions');
await get('GET /api/templates', heavy, '/api/templates');
await get('GET /api/settings', heavy, '/api/settings');
await get('GET /api/trends', heavy, '/api/trends');
await get('GET /api/operations (prima pagina, 30)', heavy, '/api/operations');
await get('GET /api/operations (limit=100)', heavy, '/api/operations?limit=100');
await get('GET /api/operations (offset 1000)', heavy, '/api/operations?offset=1000', { iterations: 15 });
await get('GET /api/operations (offset ~metà storico)', heavy, `/api/operations?offset=${Math.floor(operationCount / 2)}`, { iterations: 10 });
await get('GET /api/operations (offset ultima pagina)', heavy, `/api/operations?offset=${Math.max(0, operationCount - 20)}`, { iterations: 10 });
await get('GET /api/operations?bucketId=…', heavy, `/api/operations?bucketId=${midBucket}`);
await get('GET /api/operations?year&month (recente)', heavy, `/api/operations?year=${now.getFullYear()}&month=${now.getMonth() + 1}`);
await get('GET /api/operations?year&month (2 anni fa)', heavy, `/api/operations?year=${oldYear}&month=6`);
await get('GET /api/operations?bucketId&year', heavy, `/api/operations?bucketId=${midBucket}&year=${oldYear}`);
await get('GET /api/planned-expenses (mese corrente)', heavy, `/api/planned-expenses?month=${currentMonth}`);
await get('GET /api/planned-expenses (12 mesi fa)', heavy, `/api/planned-expenses?month=${monthsAgo(12)}`);
await get('GET /api/planned-expenses/manage', heavy, '/api/planned-expenses/manage');
await get('GET /api/backup/exports', heavy, '/api/backup/exports');
await get(`GET /api/buckets/:id/logo`, heavy, `/api/buckets/${midBucket}/logo`);
await get('GET /api/users/:id/avatar (assente)', heavy, `/api/users/${heavy.id}/avatar`, { expected: [404] });
await get('GET /api/admin/users (5000+ utenti)', admin, '/api/admin/users');
await get('GET /api/dashboard (utente di sfondo)', background[0]!, '/api/dashboard');
await get('GET /api/operations (utente di sfondo)', background[0]!, '/api/operations');

// ---------- 2. esportazione/validazione backup ----------
console.error('\n-- backup');
// --skip-backup: a 1M operazioni l'export occupa gigabyte e può far terminare il processo del benchmark.
const skipBackup = args['skip-backup'] === 'true';
const bodyLimit = 2 * 1024 * 1024;
let backupBody: unknown = null;
let backupBytes = 0;
let exportP50 = NaN;
let validateStatuses: Record<string, number> = {};
if (skipBackup) {
  console.error('  (export e validate dell\'utente pesante saltati)');
} else {
  exportP50 = (await measure('GET /api/backup/export', () => call(heavy, 'GET', '/api/backup/export'), { iterations: 6, warmup: 1 })).p50;
  const exported = await call(heavy, 'GET', '/api/backup/export');
  backupBytes = exported.bytes;
  console.error(`  dimensione backup utente pesante: ${(backupBytes / 1048576).toFixed(2)} MiB (limite body ${bodyLimit / 1048576} MiB)`);
  try { backupBody = JSON.parse(exported.body); } catch { /* corpo non JSON */ }
  validateStatuses = (await measure('POST /api/backup/validate (backup pesante)', () => call(heavy, 'POST', '/api/backup/validate', backupBody), { iterations: 4, warmup: 0, expected: [200, 413] })).statuses;
}
const heavyRestorable = backupBytes <= bodyLimit;

// ---------- 3. concorrenza ----------
console.error('\n-- concorrenza (20 richieste in parallelo, 100 totali per rotta)');
async function concurrent(name: string, path: string, session: Session, total = 100, width = 20) {
  const samples: number[] = []; let bad = 0; let next = 0;
  const started = performance.now();
  await Promise.all(Array.from({ length: width }, async () => {
    while (next < total) {
      next += 1;
      const outcome = await call(session, 'GET', path);
      if (outcome.status === 200) samples.push(outcome.ms); else bad += 1;
    }
  }));
  const wall = performance.now() - started;
  const sorted = samples.sort((a, b) => a - b);
  const row = { name, p50: round(percentile(sorted, 50)), p95: round(percentile(sorted, 95)), max: round(sorted[sorted.length - 1] ?? NaN), wallMs: Math.round(wall), rps: round(total / (wall / 1000)), bad };
  concurrency.push(row);
  console.error(`${name.padEnd(36)} p50=${String(row.p50).padStart(9)}ms  p95=${String(row.p95).padStart(9)}ms  totale=${row.wallMs}ms  ${row.rps} req/s  scartate=${bad}`);
}
const concurrency: Array<Record<string, unknown>> = [];
await concurrent('dashboard x20', '/api/dashboard', heavy);
await concurrent('operations x20', '/api/operations', heavy);
await concurrent('trends x20', '/api/trends', heavy, 40);
await concurrent('planned-expenses x20', `/api/planned-expenses?month=${currentMonth}`, heavy);

// ---------- 4. scritture sull'utente pesante ----------
console.error('\n-- scritture (utente pesante)');
const uuid = () => randomUUID();
const pick = (index: number, offset = 0) => buckets[(Math.abs(index) + offset) % buckets.length]!;
await measure('POST /api/buckets/:id/adjust', (i) => call(heavy, 'POST', `/api/buckets/${pick(i)}/adjust`, { mode: 'add', amountCents: '100', idempotencyKey: uuid() }));
await measure('POST /api/transfers', (i) => call(heavy, 'POST', '/api/transfers', { fromBucketId: pick(i), toBucketId: pick(i, 1), amountCents: '1', idempotencyKey: uuid() }));
await measure('POST /api/distributions (5 voci)', (i) => call(heavy, 'POST', '/api/distributions', {
  totalCents: '500', entries: Array.from({ length: 5 }, (_, k) => ({ bucketId: pick(i, k), amountCents: '100' })), idempotencyKey: uuid() }));
const wide = Math.min(buckets.length, 50);
await measure(`POST /api/distributions (${wide} voci)`, (i) => call(heavy, 'POST', '/api/distributions', {
  totalCents: String(wide * 100), entries: Array.from({ length: wide }, (_, k) => ({ bucketId: pick(i, k), amountCents: '100' })), idempotencyKey: uuid() }), { iterations: 20 });
let rebalanceTarget = BigInt((await pool.query(`SELECT SUM(balance_cents)::text AS s FROM buckets WHERE id=ANY($1::uuid[])`, [buckets.slice(0, 5)])).rows[0].s);
await measure('POST /api/rebalances (5 bucket)', () => { rebalanceTarget += 100n; return call(heavy, 'POST', '/api/rebalances', { bucketIds: buckets.slice(0, 5), targetTotalCents: rebalanceTarget.toString(), idempotencyKey: uuid() }); });
await measure(`PUT /api/buckets/order (${buckets.length} bucket)`, (i) => {
  const ids = [...buckets]; if (i % 2 === 0) ids.reverse();
  return call(heavy, 'PUT', '/api/buckets/order', { ids });
});
await measure('PATCH /api/buckets/:id/total-visibility', (i) => call(heavy, 'PATCH', `/api/buckets/${midBucket}/total-visibility`, { includeInTotal: i % 2 === 0 }));
await measure('PATCH /api/buckets/:id', (i) => call(heavy, 'PATCH', `/api/buckets/${pick(i)}`, { name: `Bucket ${Math.abs(i) % buckets.length + 1}`, type: 'spending', icon: 'wallet', color: '#8B5CF6', institution: 'Banca 1' }));
const created: string[] = [];
await measure('POST /api/buckets (crea)', async (i) => {
  const response = await call(heavy, 'POST', '/api/buckets', { name: `Nuovo ${i} ${uuid().slice(0, 6)}`, type: 'saving', icon: 'wallet', color: '#8B5CF6' });
  if (response.status === 201) created.push(JSON.parse(response.body).id);
  return response;
});
const toDelete = [...created];
await measure('DELETE /api/buckets/:id (archivia)', () => call(heavy, 'DELETE', `/api/buckets/${toDelete.pop()}`), { iterations: Math.min(toDelete.length, 20), warmup: 0 });
const institutions = (await pool.query<{ institution: string }>('SELECT DISTINCT institution FROM buckets WHERE user_id=$1 AND institution IS NOT NULL AND archived_at IS NULL', [heavy.id])).rows;
if (institutions[0]) await measure('PUT /api/institutions/check', (i) => call(heavy, 'PUT', '/api/institutions/check', { institution: institutions[0]!.institution, actualBalanceCents: String(100000 + i) }));
await measure('PUT /api/settings', () => call(heavy, 'PUT', '/api/settings', { theme: 'dark', hideAmounts: false, quickAmountsCents: ['5000', '10000'] }));
const templateItems = buckets.slice(0, 5).map((bucketId) => ({ bucketId, amountCents: '1000' }));
const templateIds: string[] = [];
await measure('POST /api/templates', async (i) => {
  const response = await call(heavy, 'POST', '/api/templates', { name: `Perf ${i} ${uuid().slice(0, 6)}`, mode: 'fixed', items: templateItems });
  if (response.status === 201) templateIds.push(JSON.parse(response.body).id);
  return response;
});
await measure('PUT /api/templates/:id', (i) => call(heavy, 'PUT', `/api/templates/${templateIds[Math.abs(i) % Math.max(1, templateIds.length)]}`, { name: `Perf mod ${i} ${uuid().slice(0, 6)}`, mode: 'fixed', items: templateItems }));
await measure('DELETE /api/templates/:id', () => call(heavy, 'DELETE', `/api/templates/${templateIds.pop()}`), { iterations: Math.min(templateIds.length, 20), warmup: 0 });

console.error('\n-- spese pianificate (scritture)');
const plannedIds: string[] = [];
await measure('POST /api/planned-expenses', async (i) => {
  const response = await call(heavy, 'POST', '/api/planned-expenses', {
    name: `Bench ${i}`, bucketId: pick(i), amountCents: '5000', amountMode: i % 2 ? 'estimated' : 'fixed', frequency: 'monthly', dueRule: 'month', startMonth: monthsAgo(2), category: 'subscription' });
  if (response.status === 201) plannedIds.push(JSON.parse(response.body).id);
  return response;
}, { iterations: 20 });
const target = plannedIds[0];
if (target) {
  await measure('PATCH /api/planned-expenses/:id', (i) => call(heavy, 'PATCH', `/api/planned-expenses/${target}`, {
    name: `Bench mod ${i}`, bucketId: pick(i), amountCents: '5100', amountMode: 'estimated', frequency: 'monthly', dueRule: 'month', startMonth: monthsAgo(2), category: 'subscription' }));
  await measure('POST /api/planned-expenses/:id/payments', () => call(heavy, 'POST', `/api/planned-expenses/${target}/payments`, { month: currentMonth, amountCents: '100', complete: false, idempotencyKey: uuid() }));
  const fresh = plannedIds[1];
  if (fresh) await measure('POST …/estimated-total-visibility (piano senza pagamenti)', (i) => call(heavy, 'POST', `/api/planned-expenses/${fresh}/estimated-total-visibility`, { month: currentMonth, includedInEstimatedTotal: i % 2 === 0, scope: 'month' }), { expected: [200, 204] });
  await measure('POST …/complete (+ reopen in setup)', () => call(heavy, 'POST', `/api/planned-expenses/${target}/complete`, { month: currentMonth }), {
    expected: [200, 204], setup: async () => { await call(heavy, 'POST', `/api/planned-expenses/${target}/reopen`, { month: currentMonth }); } });
  await measure('POST …/reopen (+ complete in setup)', () => call(heavy, 'POST', `/api/planned-expenses/${target}/reopen`, { month: currentMonth }), {
    expected: [200, 204], setup: async () => { await call(heavy, 'POST', `/api/planned-expenses/${target}/complete`, { month: currentMonth }); } });
  const finish = () => call(heavy, 'POST', `/api/planned-expenses/${target}/payments`, { month: currentMonth, amountCents: '100', complete: true, idempotencyKey: uuid() });
  await measure('POST …/correct (+ chiusura in setup)', (i) => call(heavy, 'POST', `/api/planned-expenses/${target}/correct`, { month: currentMonth, actualTotalCents: String(9000 + Math.abs(i)), idempotencyKey: uuid() }), {
    expected: [200, 201, 204], setup: async () => { await finish(); } });
  await measure('POST …/cancel-payments (+ pagamento in setup)', () => call(heavy, 'POST', `/api/planned-expenses/${target}/cancel-payments`, { month: currentMonth, idempotencyKey: uuid() }), {
    expected: [200, 201, 204], iterations: 10, setup: async () => { await finish(); } });
  const archive = [...plannedIds];
  await measure('DELETE /api/planned-expenses/:id (archivia)', () => call(heavy, 'DELETE', `/api/planned-expenses/${archive.pop()}`), { iterations: Math.min(archive.length, 15), warmup: 0, expected: [200, 204] });
  const remove = [...plannedIds];
  await measure('DELETE …/permanent', () => call(heavy, 'DELETE', `/api/planned-expenses/${remove.pop()}/permanent`), { iterations: Math.min(remove.length, 15), warmup: 0, expected: [200, 204, 409] });
}

// ---------- 5. profilo e autenticazione ----------
console.error('\n-- profilo e autenticazione');
await measure('PATCH /api/profile', () => call(heavy, 'PATCH', '/api/profile', { firstName: 'Perf', lastName: 'Heavy', gender: null }), { expected: [200, 204] });
const bg = background;
let loginIndex = 0;
await measure('POST /api/auth/login (argon2)', () => call(null, 'POST', '/api/auth/login', { email: bg[loginIndex++ % bg.length]!.email, password: 'perf-password-123456' }), { iterations: 5, warmup: 0, expected: [200, 204] });
await measure('POST /api/auth/login x4 in parallelo', async () => {
  const started = performance.now();
  const outcomes = await Promise.all(Array.from({ length: 4 }, (_, k) => call(null, 'POST', '/api/auth/login', { email: bg[(loginIndex + k) % bg.length]!.email, password: 'perf-password-123456' })));
  loginIndex += 4;
  return { ms: performance.now() - started, status: outcomes.every((o) => o.status === 200) ? 200 : 500, bytes: 0 };
}, { iterations: 3, warmup: 0 });

// ---------- 6. rotte distruttive: utente usa e getta ----------
console.error('\n-- distruttive (utente usa e getta)');
const spare = await call(throwaway, 'GET', '/api/backup/export');
let spareBody: unknown = null;
try { spareBody = JSON.parse(spare.body); } catch { /* ignora */ }
console.error(`  backup dell'utente usa e getta: ${(spare.bytes / 1048576).toFixed(2)} MiB`);
await measure('POST /api/backup/import (backup 3000 operazioni)', () => call(throwaway, 'POST', '/api/backup/import', spareBody), { iterations: 3, warmup: 0, expected: [200, 201, 204, 413] });
if (skipBackup) {
  // niente backup dell'utente pesante da reimportare
} else if (heavyRestorable) {
  await measure('POST /api/backup/import (backup utente pesante)', () => call(throwaway, 'POST', '/api/backup/import', backupBody), { iterations: 3, warmup: 0, expected: [200, 201, 204, 413] });
} else {
  const refused = await call(throwaway, 'POST', '/api/backup/import', backupBody);
  results.push({ name: 'POST /api/backup/import (backup utente pesante)', n: 0, p50: NaN, p95: NaN, min: NaN, max: NaN, mean: NaN, bytes: backupBytes,
    statuses: { [refused.status]: 1 }, dbMsPerRequest: null, queriesPerRequest: null, topQuery: null, rssMb: Math.round(process.memoryUsage().rss / 1048576),
    note: `RIFIUTATO: il backup pesa ${(backupBytes / 1048576).toFixed(2)} MiB e supera il limite di 2 MiB (stato ${refused.status}): non si può più ripristinare` });
  console.error(`POST /api/backup/import (backup utente pesante)  -> stato ${refused.status}: backup ${(backupBytes / 1048576).toFixed(2)} MiB oltre il limite di 2 MiB`);
}
await measure('POST /api/backup/reset (partial, utente usa e getta)', () => call(throwaway, 'POST', '/api/backup/reset', { mode: 'partial', confirmation: 'RESET_PARTIAL' }), { iterations: 1, warmup: 0 });
// Ultima: azzera l'utente pesante e dice quanto costa cancellare tutto lo storico.
if (args['skip-reset'] !== 'true') await measure('POST /api/backup/reset (total, UTENTE PESANTE)', () => call(heavy, 'POST', '/api/backup/reset', { mode: 'total', confirmation: 'RESET_TOTAL' }), { iterations: 1, warmup: 0 });

const outbox = Number((await pool.query('SELECT COUNT(*) FROM operation_log_outbox')).rows[0].count);
const output = { tier, log: process.env.OPERATION_LOG_ENABLED, when: new Date().toISOString(), operationCount, buckets: buckets.length, backupBytes, heavyRestorable, outboxRows: outbox, stats: sessionFile.stats, results, concurrency, exportRun: exportP50, validate: validateStatuses };
if (args.out) writeFileSync(String(args.out), JSON.stringify(output, null, 2));
console.error(`\nriga nell'outbox del log: ${outbox}`);
await app.close();
await pool.end();
