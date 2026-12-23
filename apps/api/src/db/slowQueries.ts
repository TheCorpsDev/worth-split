import pg from 'pg';

/** Oltre questa durata una query è lenta: qui il database intero pesa pochi megabyte. */
export const SLOW_QUERY_MS = 500;
const MAX_STATEMENTS = 20;

export type SlowQuery = { statement: string; occurrences: number; maxMs: number };
const slow = new Map<string, SlowQuery>();

/**
 * Nome breve di una query: comando e prima tabella, per esempio
 * `select.buckets`. Il testo SQL è sempre una costante del codice, ma i
 * parametri no: non vengono mai letti.
 */
export function statementName(sql: unknown): string {
  const text = typeof sql === 'string' ? sql : (sql as { text?: unknown } | null)?.text;
  if (typeof text !== 'string') return 'unknown';
  const verb = /[a-z]+/i.exec(text)?.[0].toLowerCase() ?? 'unknown';
  const table = /\b(?:from|into|update|join)\s+([a-z_]{1,60})\b/i.exec(text)?.[1]?.toLowerCase();
  return table ? `${verb}.${table}` : verb;
}

export function observeQuery(sql: unknown, durationMs: number): void {
  if (durationMs < SLOW_QUERY_MS) return;
  const statement = statementName(sql);
  const known = slow.get(statement);
  if (known) {
    known.occurrences += 1;
    known.maxMs = Math.max(known.maxMs, durationMs);
  } else if (slow.size < MAX_STATEMENTS) slow.set(statement, { statement, occurrences: 1, maxMs: durationMs });
}

/** Le query lente viste dall'ultima chiamata. */
export function drainSlowQueries(): SlowQuery[] {
  const seen = [...slow.values()];
  slow.clear();
  return seen;
}

/**
 * Client di PostgreSQL che misura le query. Quelle lente restano in memoria
 * fino alla prossima fotografia del sistema: scriverle subito aggiungerebbe
 * lavoro al database proprio quando è in affanno.
 */
export class TimedClient extends pg.Client {
  override query(...args: any[]): any {
    const startedAt = performance.now();
    const done = () => observeQuery(args[0], performance.now() - startedAt);
    const run = super.query as (...values: any[]) => any;
    const callback = args.at(-1);
    if (typeof callback === 'function') {
      return run.call(this, ...args.slice(0, -1), (...result: unknown[]) => { done(); callback(...result); });
    }
    const result = run.apply(this, args);
    // La promessa originale torna intatta a chi ha chiesto la query, errori compresi.
    if (typeof result?.then === 'function') result.then(done, done);
    return result;
  }
}
