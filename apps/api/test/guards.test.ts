import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setImmediate as nextTurn } from 'node:timers/promises';
import cookie from '@fastify/cookie';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));
vi.mock('../src/db/pool.js', () => ({ pool: { query: queryMock, connect: vi.fn() } }));

import { authenticate, registerAuth, requireAdmin, requireAuth, requireAuthBeforeBody, userWriteLimitOptions } from '../src/auth.js';

const config = {
  NODE_ENV: 'test' as const,
  DATABASE_URL: 'postgres://test',
  SESSION_SECRET: 'a'.repeat(32),
  APP_ORIGIN: 'http://localhost:5173',
  API_PORT: 3000,
  SESSION_DAYS: 30,
  COOKIE_SECURE: false,
  TRUST_PROXY: 'loopback',
};
const session = (overrides: object = {}) => [{ userId: '00000000-0000-4000-8000-000000000002', role: 'user', mustChangePassword: false, locale: 'it-IT', ...overrides }];
const headers = { cookie: 'worth_session=a-session' };

describe('request guards', () => {
  let app: FastifyInstance;
  const handler = vi.fn(async () => ({ ok: true }));
  // Stands for operation logging: the response leaves only when this resolves.
  let beforeSending: () => Promise<void>;

  beforeEach(async () => {
    handler.mockClear();
    queryMock.mockReset();
    beforeSending = async () => {};
    app = Fastify();
    await app.register(cookie);
    app.addHook('onSend', async (_request, _reply, payload) => { await beforeSending(); return payload; });
    registerAuth(app, config);
    app.post('/authenticate', { preHandler: authenticate }, handler);
    app.post('/user', { preHandler: requireAuth }, handler);
    app.post('/admin', { preHandler: requireAdmin }, handler);
    app.post('/large-body', { preParsing: requireAuthBeforeBody }, handler);
  });
  afterEach(async () => { await app.close(); });

  const rejections = [
    { url: '/authenticate', reason: 'no session', rows: [], status: 401 },
    { url: '/user', reason: 'no session', rows: [], status: 401 },
    { url: '/user', reason: 'a temporary password', rows: session({ mustChangePassword: true }), status: 403 },
    { url: '/admin', reason: 'no session', rows: [], status: 401 },
    { url: '/admin', reason: 'a temporary password', rows: session({ role: 'admin', mustChangePassword: true }), status: 403 },
    { url: '/admin', reason: 'a regular account', rows: session(), status: 403 },
    { url: '/large-body', reason: 'no session', rows: [], status: 401 },
  ];

  it.each(rejections)('$url answers $status with $reason and skips the handler', async ({ url, rows, status }) => {
    queryMock.mockResolvedValue({ rows });
    expect((await app.inject({ method: 'POST', url, headers })).statusCode).toBe(status);
    expect(handler).not.toHaveBeenCalled();
  });

  it.each(rejections)('$url skips the handler with $reason even if the client leaves before the answer', async ({ url, rows }) => {
    queryMock.mockResolvedValue({ rows });
    let clientLeft!: () => void;
    const closed = new Promise<void>((resolve) => { clientLeft = resolve; });
    app.addHook('onRequest', async (_request, reply) => { reply.raw.once('close', clientLeft); });
    const settled = new Promise<void>((resolve) => {
      beforeSending = async () => {
        client.destroy();
        await closed;
        // Whatever the guard left waiting for this response goes on now.
        for (let turn = 0; turn < 5; turn += 1) await nextTurn();
        resolve();
      };
    });
    await app.listen({ port: 0, host: '127.0.0.1' });
    const client = httpRequest({ host: '127.0.0.1', port: (app.server.address() as AddressInfo).port, method: 'POST', path: url, headers });
    client.on('error', () => {});
    client.end();
    await settled;
    expect(handler).not.toHaveBeenCalled();
  });

  it('runs the handler once for a valid session', async () => {
    for (const [url, rows] of [['/authenticate', session()], ['/user', session()], ['/admin', session({ role: 'admin' })], ['/large-body', session()]] as const) {
      handler.mockClear();
      queryMock.mockResolvedValue({ rows });
      expect((await app.inject({ method: 'POST', url, headers })).json()).toEqual({ ok: true });
      expect(handler).toHaveBeenCalledTimes(1);
    }
  });

  it('reports a failure of the session query without running the handler', async () => {
    queryMock.mockRejectedValue(new Error('database unavailable'));
    for (const url of ['/authenticate', '/user', '/admin', '/large-body']) {
      expect((await app.inject({ method: 'POST', url, headers })).statusCode).toBe(500);
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it('stops the writes over the limit of the account', async () => {
    queryMock.mockResolvedValue({ rows: session({ userId: '00000000-0000-4000-8000-000000000003' }) });
    for (let write = 0; write < userWriteLimitOptions.max; write += 1) await app.inject({ method: 'POST', url: '/user', headers });
    handler.mockClear();
    const response = await app.inject({ method: 'POST', url: '/user', headers });
    expect(response.statusCode).toBe(429);
    expect(response.headers['retry-after']).toBeDefined();
    expect(handler).not.toHaveBeenCalled();
  });
});
