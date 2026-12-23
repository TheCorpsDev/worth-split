/**
 * Eventi che non nascono da una richiesta: lavori pianificati, email, fonti dei
 * prezzi, stato del sistema, errori del client. Viaggiano nella stessa coda
 * delle operazioni e si distinguono per `event_dataset`.
 *
 * Valgono le stesse regole dei log operativi: mai importi, titoli, ISIN, nomi,
 * note, email o token. Qui non compare nemmeno l'utente, e dove un conteggio
 * direbbe quanti titoli ci sono negli account si registra solo l'esito.
 */
export type TelemetryDataset = 'job' | 'mail' | 'price_source' | 'system' | 'client';

export type TelemetryFields = {
  operation: string;
  status: 'success' | 'partial' | 'failed';
  duration_ms?: number;
  outcome?: string | null;
  error_code?: string | null;
  error_class?: string | null;
  app_version?: string | null;
  mail_kind?: string;
  price_source?: string;
  db_statement?: string;
  /** Quante volte è successo, quando un evento ne riassume più di uno. */
  occurrences?: number;
  client_error_kind?: string;
  client_route?: string;
  client_location?: string | null;
  api_uptime_s?: number;
  api_memory_bytes?: number;
  api_event_loop_pct?: number;
  db_size_bytes?: number;
  db_connections?: number;
  db_connections_pct?: number;
  db_pool_in_use?: number;
  db_pool_waiting?: number;
  db_longest_transaction_s?: number;
  db_transactions?: number | null;
  db_deadlocks?: number | null;
  outbox_pending?: number;
  outbox_oldest_s?: number;
  outbox_max_attempts?: number;
  prices_oldest_days?: number | null;
  prices_missing?: number;
  host_disk_free_pct?: number;
  host_memory_free_pct?: number;
  host_load_pct?: number;
};

export type TelemetryDocument = TelemetryFields & {
  '@timestamp': string;
  event_dataset: `worth-split.${TelemetryDataset}`;
  service_name: 'worth-split-api' | 'worth-split-web';
  environment: string;
  type: 'event';
};

export type Telemetry = {
  /** Non attende e non lancia mai: chi registra un evento non deve accorgersi di un guasto dei log. */
  record(dataset: TelemetryDataset, fields: TelemetryFields): void;
};

export const noTelemetry: Telemetry = { record: () => {} };

// Codici, nomi di classe, rotte: niente spazi né chiocciole. Un testo che per
// errore contenesse un nome, una nota o un indirizzo email non passa.
const identifier = /^[A-Za-z0-9_.:/-]{1,100}$/;

export function buildTelemetryDocument(dataset: TelemetryDataset, fields: TelemetryFields): TelemetryDocument {
  const safe = Object.fromEntries(Object.entries(fields).map(([key, value]) => {
    if (typeof value === 'number') return [key, Number.isFinite(value) ? value : null];
    return [key, typeof value === 'string' && identifier.test(value) ? value : null];
  })) as TelemetryFields;
  return {
    ...safe,
    '@timestamp': new Date().toISOString(),
    event_dataset: `worth-split.${dataset}`,
    service_name: dataset === 'client' ? 'worth-split-web' : 'worth-split-api',
    environment: process.env.NODE_ENV ?? 'development',
    type: 'event',
  };
}

export const errorClassOf = (error: unknown) => error instanceof Error ? error.constructor.name : 'UnknownError';
