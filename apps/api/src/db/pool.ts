import pg from 'pg';
import { loadConfig } from '../config.js';
import { TimedClient } from './slowQueries.js';

const { Pool } = pg;

// Every request shares these connections, so none of them may be held or
// awaited without a deadline: a slow query, a stalled transaction or a full
// pool fails the single request instead of queueing everybody else forever.
export const pool = new Pool({
  Client: TimedClient,
  connectionString: loadConfig().DATABASE_URL,
  // Months and days are the Italian ones: without this PostgreSQL uses its own
  // zone (UTC in the container) and a movement made at half past midnight on the
  // 1st would count in the month before.
  options: '-c TimeZone=Europe/Rome',
  max: 10,
  connectionTimeoutMillis: 10_000,
  statement_timeout: 30_000,
  idle_in_transaction_session_timeout: 30_000,
});
