import { createMcpHandler } from '@modelcontextprotocol/server';
import type { FastifyInstance, FastifyReply, FastifyRequest, RequestPayload } from 'fastify';
import { pool } from '../db/pool.js';
import { buildMcpServer, TOOL_NAMES, type Caller } from '../mcp/server.js';
import { errorClassOf } from '../observability/telemetry.js';
import { UserWriteLimiter } from '../security/userWriteLimit.js';
import { agentFor } from '../services/agentKeys.js';

export const MCP_PATH = '/api/mcp';
/** A question is a name and a few filters. */
const BODY_LIMIT = 64 * 1024;
export const agentCallLimitOptions = { max: 60, windowMs: 60_000 };

/** The operation an agent's message is recorded as: tool names come from a fixed list, never from the request. */
function operationOf(body: unknown): string {
  const { method, params } = (body ?? {}) as { method?: unknown; params?: { name?: unknown } };
  if (method !== 'tools/call') return 'mcp.protocol';
  const name = params?.name;
  return typeof name === 'string' && TOOL_NAMES.has(name) ? `mcp.${name}` : 'mcp.unknown_tool';
}

/**
 * The read-only server for AI assistants. It takes only a personal key, never
 * the session cookie, and no other route takes a key: neither can be used in
 * place of the other. It does not go through `requireAuth`, which would count
 * every question against the writes of the account.
 */
export function registerMcpRoute(app: FastifyInstance): void {
  const limiter = new UserWriteLimiter(agentCallLimitOptions);

  /** False when the caller was already answered: no valid key, or too many calls with it. */
  async function admit(request: FastifyRequest, reply: FastifyReply): Promise<boolean> {
    const agent = await agentFor(pool, request.headers.authorization);
    if (!agent) {
      reply.code(401).header('www-authenticate', 'Bearer realm="worth-split"').send({ error: 'AGENT_KEY_INVALID' });
      return false;
    }
    request.userId = agent.userId;
    request.userRole = agent.role;
    request.locale = agent.locale;
    const decision = limiter.reserve(agent.keyId);
    if (!decision.allowed) reply.code(429).header('retry-after', decision.retryAfterSeconds).send({ error: 'RATE_LIMITED' });
    return decision.allowed;
  }

  const handler = createMcpHandler((context) => buildMcpServer(context.authInfo!.extra!.caller as Caller), {
    // Nothing here changes on its own, so there is nothing to subscribe to.
    maxSubscriptions: 0,
    onerror: (error) => app.log.warn({ errorClass: errorClassOf(error) }, 'MCP request refused'),
    logger: {},
  });
  app.addHook('onClose', () => handler.close());

  app.post(MCP_PATH, {
    bodyLimit: BODY_LIMIT,
    // Before the body is read, as for the backup: a stranger cannot make the server buffer it.
    preParsing: (request: FastifyRequest, reply: FastifyReply, payload: RequestPayload, done: (error?: Error | null, payload?: RequestPayload) => void) => {
      admit(request, reply).then((admitted) => { if (admitted) done(null, payload); }, done);
    },
  }, async (request, reply) => {
    request.operationName = operationOf(request.body);
    // The older protocol allows many calls in one message, which would count as one against the limit.
    if (Array.isArray(request.body)) return reply.code(400).send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Batches are not supported: send one message at a time' } });
    // Stands if the tool is never reached: unknown name, or input that does not match its schema.
    if (request.operationName !== 'mcp.protocol') request.operationOutcome = 'rejected';
    const caller: Caller = {
      userId: request.userId, locale: request.locale, log: request.log,
      report: (outcome) => { request.operationOutcome = outcome; },
    };
    const headers = new Headers();
    for (const [name, value] of Object.entries(request.headers)) {
      if (typeof value === 'string' && (name === 'accept' || name === 'content-type' || name.startsWith('mcp-'))) headers.set(name, value);
    }
    const response = await handler.fetch(new Request(`http://worth-split.internal${MCP_PATH}`, { method: 'POST', headers }), {
      parsedBody: request.body, authInfo: { token: '', clientId: 'agent-key', scopes: [], extra: { caller } },
    });
    // Read to the end first: the operation is recorded when the answer leaves, and by then the tool has finished.
    const body = await response.text();
    const type = response.headers.get('content-type');
    if (type) reply.header('content-type', type);
    return reply.code(response.status).send(body || null);
  });

  // The other methods of the protocol keep a stream or a session open: there are none here.
  app.route({ method: ['GET', 'DELETE'], url: MCP_PATH, exposeHeadRoute: false, handler: (_request, reply) => reply.code(405).header('allow', 'POST').send({ error: 'METHOD_NOT_ALLOWED' }) });
}
