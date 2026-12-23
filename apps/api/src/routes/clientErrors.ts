import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../auth.js';
import type { Telemetry } from '../observability/telemetry.js';

// Solo forme prevedibili: il messaggio dell'errore può contenere importi o nomi
// e non viene accettato. La posizione è riga e colonna nel nostro codice compilato.
const clientErrorInput = z.strictObject({
  kind: z.enum(['render', 'script', 'promise']),
  name: z.string().regex(/^[A-Za-z]{1,40}$/),
  route: z.string().regex(/^\/[a-z/:-]{0,100}$/),
  location: z.string().regex(/^[\w.-]{1,60}\.js:\d{1,7}:\d{1,7}$/).nullable(),
  version: z.string().regex(/^[\w-]{1,40}$/),
});

/**
 * Errori dell'interfaccia: senza questa segnalazione nessuno li vedrebbe.
 * Non passa da `requireAuth`, che conta le scritture dell'account: una
 * schermata che sbaglia a ripetizione non deve bloccare un trasferimento.
 */
export function registerClientErrorRoutes(app: FastifyInstance, telemetry: Telemetry): void {
  app.post('/api/client-errors', { preHandler: authenticate, bodyLimit: 2048, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    const input = clientErrorInput.parse(request.body);
    telemetry.record('client', {
      operation: 'client.error',
      status: 'failed',
      client_error_kind: input.kind,
      client_route: input.route,
      client_location: input.location,
      error_class: input.name,
      app_version: input.version.slice(0, 7),
    });
    return reply.code(204).send();
  });
}
