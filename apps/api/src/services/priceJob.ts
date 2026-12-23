import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';
import { refreshPrices } from './holdings.js';

const TICK_MS = 15 * 60_000;
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false });

/** Weekdays from the opening of the European exchanges to shortly after the close, with prices 15 minutes late. */
export function isTradingTime(now: Date): boolean {
  const parts = Object.fromEntries(clock.formatToParts(now).map((part) => [part.type, part.value]));
  const minutes = Number(parts.hour) * 60 + Number(parts.minute);
  return !['Sat', 'Sun'].includes(parts.weekday!) && minutes >= 9 * 60 && minutes <= 18 * 60 + 15;
}

/** Keeps the prices of the held securities up to date until the returned function is called. */
export function startPriceJob(deps: { db: Pick<Pool, 'query'>; log: FastifyBaseLogger }): () => void {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      // Out of hours only a security without any price is worth asking for, as after an import.
      const missing = await deps.db.query(`SELECT 1 FROM bucket_holdings h JOIN buckets b ON b.id=h.bucket_id AND b.archived_at IS NULL AND b.value_tracking='automatic' WHERE NOT EXISTS(SELECT 1 FROM instrument_prices p WHERE p.isin=h.isin) LIMIT 1`);
      if (!isTradingTime(new Date()) && !missing.rows.length) return;
      const { updated, failed } = await refreshPrices(deps.db);
      if (failed) deps.log.warn({ updated, failed }, 'Some market prices are unavailable');
    } catch (error) {
      deps.log.error({ errorClass: error instanceof Error ? error.constructor.name : 'UnknownError' }, 'Price job failed');
    } finally { running = false; }
  };
  const first = setTimeout(() => void run(), 20_000);
  const timer = setInterval(() => void run(), TICK_MS);
  first.unref();
  timer.unref();
  return () => { clearTimeout(first); clearInterval(timer); };
}
