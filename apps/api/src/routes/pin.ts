import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { clearSessionCookie, presentedSessionTokens, requireAuth, sessionDigest } from '../auth.js';
import type { Config } from '../config.js';
import { pool } from '../db/pool.js';
import { checkPin, hashPin, readPinHash, type PinResult } from '../services/accountPin.js';

const pin = z.string().regex(/^\d{6}$/);
const verifyInput = z.object({ pin });
const saveInput = z.object({
  pin,
  currentPin: pin.optional(),
  /** Moves here a PIN chosen when it lived on the device: only the first one ever is taken. */
  adopt: z.boolean().default(false),
});
const removeInput = z.object({ currentPin: pin });

export function registerPinRoutes(app: FastifyInstance, config: Config): void {
  const secret = config.SESSION_SECRET;
  const guard = { preHandler: requireAuth, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };

  async function check(request: FastifyRequest, reply: FastifyReply, value: string, pinHash: string | null): Promise<PinResult> {
    const outcome = await checkPin(request.userId, presentedSessionTokens(request).map(sessionDigest), value, pinHash, secret);
    request.operationOutcome = outcome.result;
    if (outcome.result === 'exhausted') clearSessionCookie(reply, config);
    return outcome;
  }

  app.post('/api/pin/verify', guard, async (request, reply) => {
    const input = verifyInput.parse(request.body);
    return check(request, reply, input.pin, await readPinHash(request.userId));
  });

  app.put('/api/pin', guard, async (request, reply) => {
    const input = saveInput.parse(request.body);
    const current = await readPinHash(request.userId);
    if (current !== null && !input.adopt) {
      if (input.currentPin === undefined) return reply.code(409).send({ error: 'PIN_REQUIRED' });
      const outcome = await check(request, reply, input.currentPin, current);
      if (outcome.result !== 'ok') return outcome;
    }
    // The condition holds the PIN that was just checked: two devices changing
    // it together cannot overwrite each other.
    const saved = await pool.query(
      `UPDATE users SET pin_hash=$1,pin_updated_at=now(),updated_at=now()
       WHERE id=$2 AND pin_hash IS NOT DISTINCT FROM $3 AND (NOT $4 OR pin_updated_at IS NULL)`,
      [await hashPin(input.pin, secret), request.userId, current, input.adopt],
    );
    if (!saved.rowCount) return reply.code(409).send({ error: 'PIN_ALREADY_SET' });
    return { result: 'ok' };
  });

  app.post('/api/pin/remove', guard, async (request, reply) => {
    const input = removeInput.parse(request.body);
    const current = await readPinHash(request.userId);
    const outcome = await check(request, reply, input.currentPin, current);
    if (outcome.result !== 'ok') return outcome;
    const removed = await pool.query(
      'UPDATE users SET pin_hash=NULL,pin_updated_at=now(),updated_at=now() WHERE id=$1 AND pin_hash=$2',
      [request.userId, current],
    );
    if (!removed.rowCount) return reply.code(409).send({ error: 'PIN_ALREADY_SET' });
    return { result: 'ok' };
  });
}
