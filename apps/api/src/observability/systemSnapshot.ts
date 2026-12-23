import { availableParallelism, freemem, loadavg, totalmem } from 'node:os';
import { statfs } from 'node:fs/promises';
import { performance, type EventLoopUtilization } from 'node:perf_hooks';
import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';
import { drainSlowQueries } from '../db/slowQueries.js';
import { recordPriceSources } from '../services/priceSourceStats.js';
import { errorClassOf, type Telemetry } from './telemetry.js';

const TICK_MS = 5 * 60_000;
type Database = Pick<Pool, 'query'> & Partial<Pick<Pool, 'totalCount' | 'idleCount' | 'waitingCount'>>;
type Counters = { transactions: number; deadlocks: number };

const percent = (part: number, whole: number) => whole > 0 ? Math.round(part / whole * 1000) / 10 : 0;
const tenth = (value: number) => Math.round(value * 10) / 10;

type Row = {
  dbSize: string; connections: number; maxConnections: number; longestTransaction: number;
  transactions: string; deadlocks: string;
  outboxPending: number; outboxOldest: number; outboxMaxAttempts: number;
  pricesOldestDays: number | null; pricesMissing: boolean;
};

// Dei titoli si legge solo l'età del prezzo più vecchio e se ne manca qualcuno:
// quanti sono, e quali, sono dati finanziari degli utenti.
const snapshotQuery = `SELECT pg_database_size(current_database())::text AS "dbSize",
  activity.connections, current_setting('max_connections')::int AS "maxConnections", activity.longest AS "longestTransaction",
  stats.xact_commit::text AS transactions, stats.deadlocks::text AS deadlocks,
  outbox.pending AS "outboxPending", outbox.oldest AS "outboxOldest", outbox.attempts AS "outboxMaxAttempts",
  prices.oldest AS "pricesOldestDays", prices.missing AS "pricesMissing"
FROM pg_stat_database stats
CROSS JOIN LATERAL (SELECT count(*)::int AS connections,
    COALESCE(max(extract(epoch FROM now()-xact_start)) FILTER (WHERE pid<>pg_backend_pid()),0)::float8 AS longest
  FROM pg_stat_activity WHERE datname=current_database()) activity
CROSS JOIN LATERAL (SELECT count(*)::int AS pending, COALESCE(extract(epoch FROM now()-min(created_at)),0)::float8 AS oldest,
    COALESCE(max(attempts),0)::int AS attempts
  FROM operation_log_outbox WHERE published_at IS NULL) outbox
CROSS JOIN LATERAL (SELECT max(extract(epoch FROM now()-p.priced_at)/86400)::float8 AS oldest, COALESCE(bool_or(p.isin IS NULL),false) AS missing
  FROM bucket_holdings h JOIN buckets b ON b.id=h.bucket_id AND b.archived_at IS NULL AND b.value_tracking='automatic'
  LEFT JOIN instrument_prices p ON p.isin=h.isin) prices
WHERE stats.datname=current_database()`;

/** Fotografa database, coda dei log, processo e server. Restituisce la funzione che la scatta. */
export function systemSnapshot(deps: { db: Database; telemetry: Telemetry; version: string | null }): () => Promise<void> {
  let previous: Counters | null = null;
  let loop: EventLoopUtilization = performance.eventLoopUtilization();
  return async () => {
    const startedAt = performance.now();
    const row = (await deps.db.query<Row>(snapshotQuery)).rows[0];
    const queryMs = performance.now() - startedAt;
    if (!row) return;
    // Il container non ha un disco suo: il filesystem radice sta su quello del server.
    const disk = await statfs('/').catch(() => null);
    const counters = { transactions: Number(row.transactions), deadlocks: Number(row.deadlocks) };
    // PostgreSQL conta da sempre: interessa quanto è successo dall'ultima fotografia.
    const since = (key: keyof Counters) => previous && counters[key] >= previous[key] ? counters[key] - previous[key] : null;
    const usage = performance.eventLoopUtilization(loop);
    loop = performance.eventLoopUtilization();
    deps.telemetry.record('system', {
      operation: 'system.snapshot',
      status: 'success',
      duration_ms: Math.round(queryMs),
      app_version: deps.version,
      api_uptime_s: Math.round(process.uptime()),
      api_memory_bytes: process.memoryUsage.rss(),
      api_event_loop_pct: tenth(usage.utilization * 100),
      db_size_bytes: Number(row.dbSize),
      db_connections: row.connections,
      db_connections_pct: percent(row.connections, row.maxConnections),
      db_pool_in_use: (deps.db.totalCount ?? 0) - (deps.db.idleCount ?? 0),
      db_pool_waiting: deps.db.waitingCount ?? 0,
      db_longest_transaction_s: tenth(row.longestTransaction),
      db_transactions: since('transactions'),
      db_deadlocks: since('deadlocks'),
      outbox_pending: row.outboxPending,
      outbox_oldest_s: Math.round(row.outboxOldest),
      outbox_max_attempts: row.outboxMaxAttempts,
      prices_oldest_days: row.pricesOldestDays === null ? null : tenth(row.pricesOldestDays),
      prices_missing: row.pricesMissing ? 1 : 0,
      ...(disk && { host_disk_free_pct: percent(disk.bavail, disk.blocks) }),
      host_memory_free_pct: percent(freemem(), totalmem()),
      host_load_pct: percent(loadavg()[1] ?? 0, availableParallelism()),
    });
    previous = counters;
    for (const query of drainSlowQueries()) {
      deps.telemetry.record('system', {
        operation: 'db.slow_query', status: 'success', db_statement: query.statement, occurrences: query.occurrences, duration_ms: Math.round(query.maxMs),
      });
    }
    // Quelle chieste dalle schermate; il lavoro dei prezzi registra da sé le proprie.
    recordPriceSources(deps.telemetry);
  };
}

/**
 * Avvio dell'API: se l'ultima traccia di quella precedente non è una chiusura
 * regolare, il processo è stato interrotto (errore, memoria esaurita, riavvio
 * del server).
 */
export async function recordStart(deps: { db: Database; telemetry: Telemetry; version: string | null }): Promise<void> {
  const last = (await deps.db.query<{ operation: string }>(
    `SELECT document->>'operation' AS operation FROM operation_log_outbox
     WHERE document->>'event_dataset'='worth-split.system' AND document->>'operation' IN ('api.stop','api.start','system.snapshot')
     ORDER BY created_at DESC LIMIT 1`,
  )).rows[0];
  deps.telemetry.record('system', {
    operation: 'api.start',
    status: 'success',
    outcome: !last ? 'first' : last.operation === 'api.stop' ? 'clean' : 'interrupted',
    app_version: deps.version,
  });
}

/** Registra avvio, fotografie ogni cinque minuti e chiusura, fino alla chiamata della funzione restituita. */
export function startSystemTelemetry(deps: { db: Database; telemetry: Telemetry; log: FastifyBaseLogger; version: string | null }): () => void {
  const fail = (error: unknown) => deps.log.warn({ errorClass: errorClassOf(error) }, 'System telemetry failed');
  const take = systemSnapshot(deps);
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    await take().catch(fail);
    running = false;
  };
  void recordStart(deps).catch(fail);
  const first = setTimeout(() => void run(), 15_000);
  const timer = setInterval(() => void run(), TICK_MS);
  first.unref();
  timer.unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
    deps.telemetry.record('system', { operation: 'api.stop', status: 'success', app_version: deps.version });
  };
}
