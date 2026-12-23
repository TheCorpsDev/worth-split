import { ZodError } from 'zod';
import type { Telemetry } from '../observability/telemetry.js';

export type PriceSource = 'frankfurt' | 'yahoo';
type Outcome = { source: PriceSource; outcome: 'ok' | 'no_price' | 'error'; errorCode: string | null; calls: number; totalMs: number };
const outcomes = new Map<string, Outcome>();

/** La fonte ha risposto senza avere il titolo: è un caso normale, si passa alla successiva. */
const NOT_LISTED = new Set(['PRICE_SOURCE_404', 'PRICE_SOURCE_EMPTY']);

function errorCode(error: unknown): string {
  if (error instanceof ZodError || error instanceof SyntaxError) return 'INVALID_RESPONSE';
  if (!(error instanceof Error)) return 'UNKNOWN';
  if (error.name === 'TimeoutError' || error.name === 'AbortError') return 'TIMEOUT';
  const status = /^PRICE_SOURCE_(\d{3})$/.exec(error.message)?.[1];
  return status ? `HTTP_${status}` : 'NETWORK';
}

/** Esegue la domanda a una fonte e ne ricorda l'esito, senza cambiarne risposta o errore. */
export async function observeSource<T>(source: PriceSource, work: Promise<T | null>): Promise<T | null> {
  const startedAt = performance.now();
  const note = (outcome: Outcome['outcome'], code: string | null) => {
    const key = `${source}:${outcome}:${code}`;
    const entry = outcomes.get(key) ?? { source, outcome, errorCode: code, calls: 0, totalMs: 0 };
    entry.calls += 1;
    entry.totalMs += performance.now() - startedAt;
    outcomes.set(key, entry);
  };
  try {
    const result = await work;
    note(result === null ? 'no_price' : 'ok', null);
    return result;
  } catch (error) {
    if (error instanceof Error && NOT_LISTED.has(error.message)) note('no_price', null);
    else note('error', errorCode(error));
    throw error;
  }
}

/**
 * Un evento per fonte ed esito, non uno per domanda: il numero di domande
 * direbbe quanti titoli ci sono negli account.
 */
export function recordPriceSources(telemetry: Telemetry): void {
  for (const { source, outcome, errorCode: code, calls, totalMs } of outcomes.values()) {
    telemetry.record('price_source', {
      operation: 'price_source.query',
      status: outcome === 'error' ? 'failed' : 'success',
      price_source: source,
      outcome,
      error_code: code,
      duration_ms: Math.round(totalMs / calls),
    });
  }
  outcomes.clear();
}
