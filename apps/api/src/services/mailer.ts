import { createHash } from 'node:crypto';
import { createTransport } from 'nodemailer';
import type { FastifyBaseLogger } from 'fastify';
import type { Config } from '../config.js';
import { errorClassOf, type Telemetry } from '../observability/telemetry.js';

/** Per i log: l'oggetto non si può usare, perché può contenere il nome di un bucket. */
export type MailKind = 'invite' | 'password_reset' | 'password_changed' | 'email_changed' | 'stale_reminder' | 'planned_due' | 'balance_reminder' | 'agent_key_created';
export type MailMessage = {
  kind: MailKind; to: string; subject: string; text: string; html: string;
  /** Chiesta da chi non ha fatto l'accesso: può usare solo metà dei limiti di invio. */
  anonymous?: boolean;
};

export type Mailer = {
  /** False when no SMTP server is configured: nothing can be delivered. */
  readonly enabled: boolean;
  send(message: MailMessage): Promise<void>;
};

export const disabledMailer: Mailer = {
  enabled: false,
  send: async () => { throw new Error('MAIL_NOT_CONFIGURED'); },
};

// Without SMTP settings a development server prints the messages, so the
// links can be opened locally. Production never does: a password link in the
// application log would be readable by anyone with access to the logs.
export function createMailer(config: Config, log: FastifyBaseLogger): Mailer {
  const budget = { hourly: config.MAIL_HOURLY_LIMIT ?? 50, perRecipientDaily: config.MAIL_RECIPIENT_DAILY_LIMIT ?? 10 };
  if (!config.SMTP_HOST) {
    if (config.NODE_ENV !== 'development') return disabledMailer;
    return withSendBudget({
      enabled: true,
      send: async (message) => { log.info({ mail: { to: message.to, subject: message.subject } }, `E-mail not sent (no SMTP configured):\n${message.text}`); },
    }, budget);
  }
  const port = config.SMTP_PORT ?? 587;
  const transport = createTransport({
    host: config.SMTP_HOST,
    port,
    // Port 465 speaks TLS from the start; the others upgrade with STARTTLS,
    // which is then mandatory so credentials never travel in clear text.
    secure: port === 465,
    requireTLS: port !== 465,
    // A slow provider must not hold sockets for the library default of minutes.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
    ...(config.SMTP_USERNAME ? { auth: { user: config.SMTP_USERNAME, pass: config.SMTP_PASSWORD ?? '' } } : {}),
  });
  return withSendBudget({
    enabled: true,
    send: async ({ to, subject, text, html }) => { await transport.sendMail({ from: config.MAIL_FROM, to, subject, text, html }); },
  }, budget);
}

export class MailBudgetExceededError extends Error {}

export type SendBudget = { hourly: number; perRecipientDaily: number; now?: () => number };

// Every account shares the provider quota, and anonymous reset requests can
// trigger messages: past the budget a message is refused instead of sent, so
// no caller can exhaust the quota or flood one inbox. Counters live in memory
// with the single API instance; recipients are kept only as SHA-256 digests.
// Le richieste anonime si fermano a metà di ogni limite: il resto è per inviti
// e avvisi di sicurezza, che nessuno deve poter bloccare dall'esterno.
export function withSendBudget(mailer: Mailer, budget: SendBudget): Mailer {
  const now = budget.now ?? Date.now;
  const hour = 60 * 60_000;
  const day = 24 * hour;
  type Sent = { at: number; anonymous: boolean };
  let sent: Sent[] = [];
  const perRecipient = new Map<string, Sent[]>();
  const isFull = (times: Sent[], limit: number, anonymous: boolean) => times.length >= limit
    || (anonymous && times.filter((time) => time.anonymous).length >= Math.max(1, Math.floor(limit / 2)));
  return {
    enabled: mailer.enabled,
    send: async (message) => {
      const at = now();
      const anonymous = message.anonymous === true;
      sent = sent.filter((time) => at - time.at < hour);
      for (const [key, times] of perRecipient) {
        const recent = times.filter((time) => at - time.at < day);
        if (recent.length) perRecipient.set(key, recent);
        else perRecipient.delete(key);
      }
      const recipient = createHash('sha256').update(message.to.toLowerCase()).digest('hex');
      const recipientTimes = perRecipient.get(recipient) ?? [];
      if (isFull(sent, budget.hourly, anonymous) || isFull(recipientTimes, budget.perRecipientDaily, anonymous)) throw new MailBudgetExceededError('MAIL_BUDGET_EXCEEDED');
      sent.push({ at, anonymous });
      perRecipient.set(recipient, [...recipientTimes, { at, anonymous }]);
      await mailer.send(message);
    },
  };
}

/** Codice stabile di un invio fallito. Il messaggio dell'errore no: può ripetere l'indirizzo. */
function mailErrorCode(error: unknown): string {
  if (error instanceof MailBudgetExceededError) return 'BUDGET_EXCEEDED';
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : 'UNKNOWN';
}

/** Registra l'esito di ogni invio: tipo, durata ed errore, mai il destinatario. */
export function withMailTelemetry(mailer: Mailer, telemetry: Telemetry): Mailer {
  return {
    enabled: mailer.enabled,
    send: async (message) => {
      const startedAt = performance.now();
      const note = (failure: { error_code: string; error_class: string } | null) => telemetry.record('mail', {
        operation: 'mail.send', status: failure ? 'failed' : 'success', mail_kind: message.kind, duration_ms: Math.round(performance.now() - startedAt), ...failure,
      });
      try {
        await mailer.send(message);
      } catch (error) {
        note({ error_code: mailErrorCode(error), error_class: errorClassOf(error) });
        throw error;
      }
      note(null);
    },
  };
}

// Notifications must not delay or fail the request that triggered them. The
// error is logged by class only: SMTP errors can echo the recipient address.
export function sendInBackground(mailer: Mailer, log: FastifyBaseLogger, message: MailMessage): void {
  if (!mailer.enabled) return;
  mailer.send(message).catch((error: unknown) => {
    log.error({ errorClass: error instanceof Error ? error.constructor.name : 'UnknownError' }, 'E-mail delivery failed');
  });
}
