import argon2 from 'argon2';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { pool } from '../db/pool.js';
import { localeColumn } from '../i18n/locale.js';
import { agentKeyCreatedEmail, createAgentKey, KEY_LIFETIMES, listAgentKeys, revokeAgentKey, type KeyLifetime } from '../services/agentKeys.js';
import { disabledMailer, sendInBackground, type Mailer } from '../services/mailer.js';
import type { Recipient } from '../services/passwordLinks.js';

const keyInput = z.object({
  name: z.string().trim().min(1).max(60),
  expiresIn: z.enum(Object.keys(KEY_LIFETIMES) as [KeyLifetime, ...KeyLifetime[]]).default('1_year'),
  password: z.string().min(1).max(128),
});
const keyId = z.string().uuid();

/** Only the owner manages keys, and only from the app: a key cannot create or revoke another. */
export function registerAgentKeyRoutes(app: FastifyInstance, mailer: Mailer = disabledMailer): void {
  app.get('/api/agent-keys', { preHandler: requireAuth }, async (request) => ({ keys: await listAgentKeys(pool, request.userId) }));

  // A key gives lasting access from outside: an open session is not enough to create one.
  app.post('/api/agent-keys', { preHandler: requireAuth, config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (request, reply) => {
    const input = keyInput.parse(request.body);
    const user = (await pool.query<Recipient & { passwordHash: string }>(
      `SELECT password_hash AS "passwordHash",email,first_name AS "firstName",${localeColumn} FROM users WHERE id=$1`,
      [request.userId],
    )).rows[0];
    if (!user || !(await argon2.verify(user.passwordHash, input.password))) return reply.code(400).send({ error: 'CURRENT_PASSWORD_INVALID' });

    const client = await pool.connect();
    let created: Awaited<ReturnType<typeof createAgentKey>>;
    try {
      await client.query('BEGIN');
      created = await createAgentKey(client, { userId: request.userId, passwordHash: user.passwordHash, name: input.name, lifetime: input.expiresIn });
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    if (created === 'PASSWORD_CHANGED') return reply.code(400).send({ error: 'CURRENT_PASSWORD_INVALID' });
    if (created === 'LIMIT_REACHED') return reply.code(409).send({ error: 'AGENT_KEY_LIMIT' });
    sendInBackground(mailer, request.log, agentKeyCreatedEmail(user, created.key.name));
    return reply.code(201).send(created);
  });

  app.delete('/api/agent-keys/:id', { preHandler: requireAuth }, async (request, reply) => {
    const id = keyId.parse((request.params as { id: string }).id);
    if (!(await revokeAgentKey(pool, request.userId, id))) return reply.code(404).send({ error: 'AGENT_KEY_NOT_FOUND' });
    return reply.code(204).send();
  });
}
