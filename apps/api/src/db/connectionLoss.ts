import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';

/**
 * Tiene accesa l'API quando il database chiude le connessioni, per esempio
 * perché si riavvia. Un errore che nessuno ascolta chiude il processo Node, e il
 * pool ascolta solo le connessioni ferme: una in uso da una transazione resta
 * scoperta. Ascoltare basta, perché la query in corso riceve già il suo errore e
 * il pool scarta la connessione persa e ne apre una nuova quando serve.
 */
export function surviveConnectionLoss(pool: Pool, log: Pick<FastifyBaseLogger, 'warn'>): void {
  pool.on('connect', (client) => {
    client.on('error', (error: Error & { code?: string }) => {
      log.warn({ errorCode: error.code ?? null }, 'Database connection lost');
    });
  });
  // Lo stesso errore di una connessione ferma: è già stato registrato qui sopra.
  pool.on('error', () => {});
}
