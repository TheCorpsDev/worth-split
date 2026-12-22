import { createHash, randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Same rules as database.test.ts: only against a disposable database.
const databaseUrl = process.env.TEST_DATABASE_URL;
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const PIN = '482913';
const OTHER = '730164';
const password = 'una-password-lunga';

describe.skipIf(!databaseUrl)('account PIN', () => {
  let app: FastifyInstance;
  let pool: pg.Pool;
  // The IP limits are not what is tested here.
  let address = 0;

  async function account() {
    const email = `pin-${randomUUID()}@example.it`;
    const id = (await pool.query<{ id: string }>('INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id', [email, await argon2.hash(password, { type: argon2.argon2id })])).rows[0]!.id;
    await pool.query('INSERT INTO user_settings(user_id) VALUES($1)', [id]);
    return { id, email };
  }
  /** One more device signed in to the account. */
  async function device(userId: string) {
    const token = randomUUID();
    await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 day')`, [userId, sha256(token)]);
    const send = (method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: object) =>
      app.inject({ method, url, remoteAddress: `10.9.${++address >> 8}.${address & 255}`, cookies: { worth_session: token }, ...(payload && { payload }) });
    return {
      send,
      verify: async (pin: string) => (await send('POST', '/api/pin/verify', { pin })).json() as Record<string, unknown>,
      hasPin: async () => { const me = await send('GET', '/api/auth/me'); return me.statusCode === 200 ? (me.json() as { user: { hasPin: boolean } }).user.hasPin : me.statusCode; },
      skipPause: () => pool.query('UPDATE sessions SET pin_wait_until=NULL WHERE token_hash=$1', [sha256(token)]),
    };
  }
  const login = (payload: object) => app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: `10.8.0.${++address & 255}`, payload });

  beforeAll(async () => {
    Object.assign(process.env, { DATABASE_URL: databaseUrl, SESSION_SECRET: 'i'.repeat(32), APP_ORIGIN: 'http://localhost:5173', NODE_ENV: 'test', OPERATION_LOG_ENABLED: 'false' });
    ({ pool } = await import('../../src/db/pool.js'));
    await (await import('../../src/db/migrate.js')).migrate();
    const { buildApp } = await import('../../src/app.js');
    const { loadConfig } = await import('../../src/config.js');
    app = await buildApp(loadConfig(), { logger: false });
  });
  afterAll(async () => { await app?.close(); await pool?.end(); });

  it('is one PIN for every device, never readable', async () => {
    const { id } = await account();
    const [phone, desk] = [await device(id), await device(id)];
    expect(await phone.hasPin()).toBe(false);
    expect((await phone.send('PUT', '/api/pin', { pin: PIN })).json()).toEqual({ result: 'ok' });
    expect(await desk.hasPin()).toBe(true);
    expect(await desk.verify(PIN)).toEqual({ result: 'ok' });
    const stored = (await pool.query<{ pin_hash: string }>('SELECT pin_hash FROM users WHERE id=$1', [id])).rows[0]!.pin_hash;
    expect(stored).not.toContain(PIN);
    // A copy of the database is not enough to try all the PINs.
    expect(await argon2.verify(stored, PIN)).toBe(false);
    // Saving the profile answers with the user again: the PIN must still be there.
    const profile = await phone.send('PATCH', '/api/profile', { firstName: 'Anna', lastName: null, gender: null });
    expect(profile.json()).toMatchObject({ user: { hasPin: true } });
  });

  it('needs the current PIN to change it or turn it off', async () => {
    const { id } = await account();
    const [phone, desk] = [await device(id), await device(id)];
    await phone.send('PUT', '/api/pin', { pin: PIN });
    const without = await desk.send('PUT', '/api/pin', { pin: OTHER });
    expect([without.statusCode, without.json()]).toEqual([409, { error: 'PIN_REQUIRED' }]);
    expect((await desk.send('PUT', '/api/pin', { pin: OTHER, currentPin: OTHER })).json()).toMatchObject({ result: 'wrong', left: 4 });
    await desk.skipPause();
    expect((await desk.send('PUT', '/api/pin', { pin: OTHER, currentPin: PIN })).json()).toEqual({ result: 'ok' });
    expect(await phone.verify(PIN)).toMatchObject({ result: 'wrong' });
    expect((await desk.send('POST', '/api/pin/remove', { currentPin: PIN })).json()).toMatchObject({ result: 'wrong' });
    await desk.skipPause();
    expect((await desk.send('POST', '/api/pin/remove', { currentPin: OTHER })).json()).toEqual({ result: 'ok' });
    expect(await phone.hasPin()).toBe(false);
    await phone.skipPause();
    expect(await phone.verify(PIN)).toEqual({ result: 'none' });
  });

  it('counts parallel attempts once and refuses even the right PIN during the pause', async () => {
    const { id } = await account();
    const desk = await device(id);
    await desk.send('PUT', '/api/pin', { pin: PIN });
    const results = await Promise.all(Array.from({ length: 6 }, () => desk.verify(OTHER)));
    expect(results.filter((entry) => entry.result === 'wrong')).toEqual([{ result: 'wrong', left: 4, waitMs: 2000 }]);
    expect(results.filter((entry) => entry.result === 'wait')).toHaveLength(5);
    const waiting = await desk.verify(PIN);
    expect(waiting.result).toBe('wait');
    expect(waiting.waitMs).toBeGreaterThan(0);
    expect(waiting.waitMs).toBeLessThanOrEqual(2000);
  });

  it('closes only this session at the fifth mistake, and keeps the PIN', async () => {
    const { id } = await account();
    const [phone, desk] = [await device(id), await device(id)];
    await phone.send('PUT', '/api/pin', { pin: PIN });
    for (const [left, waitMs] of [[4, 2000], [3, 5000], [2, 15000], [1, 30000]]) {
      expect(await desk.verify(OTHER)).toEqual({ result: 'wrong', left, waitMs });
      await desk.skipPause();
    }
    const last = await desk.send('POST', '/api/pin/verify', { pin: OTHER });
    expect(last.json()).toEqual({ result: 'exhausted' });
    expect(last.headers['set-cookie']).toContain('worth_session=;');
    expect(await desk.hasPin()).toBe(401);
    expect(await phone.hasPin()).toBe(true);
    expect(await phone.verify(PIN)).toEqual({ result: 'ok' });
  });

  it('forgets the mistakes after the right PIN', async () => {
    const { id } = await account();
    const desk = await device(id);
    await desk.send('PUT', '/api/pin', { pin: PIN });
    await desk.verify(OTHER);
    await desk.skipPause();
    expect(await desk.verify(PIN)).toEqual({ result: 'ok' });
    expect(await desk.verify(OTHER)).toMatchObject({ left: 4 });
  });

  it('takes the PIN of a device only if the account never had one', async () => {
    const { id } = await account();
    const [phone, desk] = [await device(id), await device(id)];
    expect((await phone.send('PUT', '/api/pin', { pin: PIN, adopt: true })).statusCode).toBe(200);
    expect((await desk.send('PUT', '/api/pin', { pin: OTHER, adopt: true })).json()).toEqual({ error: 'PIN_ALREADY_SET' });
    expect(await desk.verify(PIN)).toEqual({ result: 'ok' });
    await phone.send('POST', '/api/pin/remove', { currentPin: PIN });
    // Turned off by the user: an old copy must not bring it back.
    expect((await desk.send('PUT', '/api/pin', { pin: OTHER, adopt: true })).statusCode).toBe(409);
    expect(await desk.hasPin()).toBe(false);
    expect((await desk.send('PUT', '/api/pin', { pin: OTHER })).json()).toEqual({ result: 'ok' });
  });

  it('a forgotten PIN goes only with the password of the same account', async () => {
    const [anna, bruno] = [await account(), await account()];
    const [annaPhone, brunoPhone] = [await device(anna.id), await device(bruno.id)];
    await annaPhone.send('PUT', '/api/pin', { pin: PIN });
    await brunoPhone.send('PUT', '/api/pin', { pin: PIN });
    expect((await login({ email: anna.email, password: 'sbagliata', forgetPinFor: anna.id })).statusCode).toBe(401);
    expect((await login({ email: bruno.email, password, forgetPinFor: anna.id })).json()).toMatchObject({ user: { hasPin: true } });
    expect((await login({ email: anna.email, password })).json()).toMatchObject({ user: { hasPin: true } });
    expect([await annaPhone.hasPin(), await brunoPhone.hasPin()]).toEqual([true, true]);
    expect((await login({ email: anna.email, password, forgetPinFor: anna.id })).json()).toMatchObject({ user: { hasPin: false } });
    expect([await annaPhone.hasPin(), await brunoPhone.hasPin()]).toEqual([false, true]);
  });

  it('refuses anything that is not six digits, and requests without a session', async () => {
    const { id } = await account();
    const desk = await device(id);
    for (const pin of ['12345', '1234567', '12a456', '']) expect((await desk.send('PUT', '/api/pin', { pin })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/pin/verify', payload: { pin: PIN } })).statusCode).toBe(401);
  });

  it('is not part of the backup, and importing keeps it', async () => {
    const { id } = await account();
    const desk = await device(id);
    await desk.send('PUT', '/api/pin', { pin: PIN });
    const backup = await desk.send('GET', '/api/backup/export');
    expect(backup.statusCode).toBe(200);
    expect(backup.body).not.toMatch(/pin_?hash|hasPin/i);
    expect((await desk.send('POST', '/api/backup/import', backup.json() as object)).statusCode).toBeLessThan(300);
    expect(await desk.verify(PIN)).toEqual({ result: 'ok' });
  });
});
