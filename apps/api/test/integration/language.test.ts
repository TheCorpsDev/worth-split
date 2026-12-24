import { createHash, randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type Sent = { to: string; subject: string; text: string; html: string };
const { sent } = vi.hoisted(() => ({ sent: [] as Sent[] }));
// Il server crede di avere una casella vera: le email si fermano qui.
vi.mock('nodemailer', () => ({ createTransport: () => ({ sendMail: async (message: Sent) => { sent.push(message); } }) }));

// Same rules as database.test.ts: only against a disposable database.
const databaseUrl = process.env.TEST_DATABASE_URL;
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const password = 'quack-quack-quack';
type Locale = 'it-IT' | 'en-GB';

describe.skipIf(!databaseUrl)('language against a real PostgreSQL', () => {
  let app: FastifyInstance;
  let pool: pg.Pool;
  let passwordHash: string;

  async function account(options: { locale?: Locale; role?: 'user' | 'admin'; mustChangePassword?: boolean } = {}) {
    const email = `lang-${randomUUID()}@example.it`;
    const id = (await pool.query<{ id: string }>(
      `INSERT INTO users(email,password_hash,role,first_name,must_change_password) VALUES($1,$2,$3,'Pippo',$4) RETURNING id`,
      [email, passwordHash, options.role ?? 'user', options.mustChangePassword ?? false],
    )).rows[0]!.id;
    await pool.query('INSERT INTO user_settings(user_id) VALUES($1)', [id]);
    if (options.locale) await pool.query('UPDATE user_settings SET locale=$2 WHERE user_id=$1', [id, options.locale]);
    const token = randomUUID();
    await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 day')`, [id, sha256(token)]);
    const cookies = { worth_session: token };
    const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: object) => app.inject({ method, url, cookies, ...(payload && { payload }) });
    return { id, email, cookies, call };
  }
  const settings = { theme: 'dark', hideAmounts: false, quickAmountsCents: ['5000'] };
  const mailsTo = async (email: string, count = 1) => vi.waitFor(() => {
    const found = sent.filter((message) => message.to === email);
    expect(found).toHaveLength(count);
    return found;
  });

  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: databaseUrl, SESSION_SECRET: 'i'.repeat(32), APP_ORIGIN: 'https://worth.example.it', NODE_ENV: 'test', OPERATION_LOG_ENABLED: 'false',
      SMTP_HOST: 'smtp.example.it', MAIL_FROM: 'Worth Split <no-reply@example.it>', MAIL_HOURLY_LIMIT: '500',
    });
    ({ pool } = await import('../../src/db/pool.js'));
    await (await import('../../src/db/migrate.js')).migrate();
    const { buildApp } = await import('../../src/app.js');
    const { loadConfig } = await import('../../src/config.js');
    app = await buildApp(loadConfig(), { logger: false });
    passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  });
  beforeEach(() => { sent.length = 0; });
  afterAll(async () => { await app?.close(); await pool?.end(); });

  it('starts in Italian and changes only when asked to', async () => {
    const user = await account();
    expect((await user.call('GET', '/api/settings')).json().settings.locale).toBe('it-IT');
    expect((await user.call('GET', '/api/auth/me')).json().user.locale).toBe('it-IT');

    const changed = await user.call('PUT', '/api/settings', { ...settings, locale: 'en-GB' });
    expect(changed.json().settings).toMatchObject({ ...settings, locale: 'en-GB' });
    // Un'app che non conosce la lingua salva il tema senza riportare l'italiano.
    const theme = await user.call('PUT', '/api/settings', { ...settings, theme: 'light' });
    expect(theme.json().settings).toMatchObject({ theme: 'light', locale: 'en-GB' });
    expect((await user.call('GET', '/api/auth/me')).json().user.locale).toBe('en-GB');

    expect((await user.call('PUT', '/api/settings', { ...settings, locale: 'fr-FR' })).statusCode).toBe(400);
    await expect(pool.query(`UPDATE user_settings SET locale='fr-FR' WHERE user_id=$1`, [user.id])).rejects.toThrow(/user_settings_locale_check/);
  });

  it('gives the language with every answer that says who is signed in', async () => {
    const user = await account({ locale: 'en-GB', mustChangePassword: true });
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: user.email, password } });
    expect(login.json().user).toMatchObject({ locale: 'en-GB', mustChangePassword: true });
    const other = await account({ locale: 'en-GB' });
    expect((await other.call('PATCH', '/api/profile', { firstName: 'Clarabella', lastName: null, gender: null })).json().user.locale).toBe('en-GB');
  });

  it('keeps the language in a backup, and reads the ones that do not have it', async () => {
    const user = await account({ locale: 'en-GB' });
    const backup = (await user.call('GET', '/api/backup/export')).json();
    expect(backup.settings.locale).toBe('en-GB');
    const restore = async (locale: unknown) => {
      const response = await user.call('POST', '/api/backup/import', { ...backup, settings: { ...backup.settings, locale } });
      expect(response.statusCode, response.body).toBe(204);
      return (await user.call('GET', '/api/settings')).json().settings.locale;
    };
    expect(await restore(undefined)).toBe('it-IT');
    expect(await restore('en-GB')).toBe('en-GB');
    expect(await restore('de-DE')).toBe('it-IT');
  });

  it.each([
    ['it-IT', 'Reimposta la password', 'Password modificata', 'Il tuo account è pronto', 'Email di accesso modificata'],
    ['en-GB', 'Reset your password', 'Password changed', 'Your account is ready', 'Sign-in e-mail changed'],
  ] as const)('writes to each account in its language: %s', async (locale, reset, changed, invite, emailChanged) => {
    // Chi amministra usa l'altra lingua: non deve contare.
    const admin = await account({ role: 'admin', locale: locale === 'it-IT' ? 'en-GB' : 'it-IT' });
    const lang = locale === 'en-GB' ? '&lang=en' : '';
    const subjects = async (email: string, count: number) => (await mailsTo(email, count)).map((message) => message.subject.replace(' — Worth Split', ''));

    const forgot = await account({ locale });
    await app.inject({ method: 'POST', url: '/api/auth/password-reset/request', payload: { email: forgot.email } });
    const [request] = await mailsTo(forgot.email);
    expect(request!.subject).toContain(reset);
    expect(request!.html).toContain(`<html lang="${locale.slice(0, 2)}">`);
    const link = /reimposta-password#token=([\w-]+)(&lang=en)?/.exec(request!.text)!;
    expect(link[2] ?? '').toBe(lang);
    // Il link porta la lingua accanto al codice, che resta valido.
    await app.inject({ method: 'POST', url: '/api/auth/password-reset', payload: { token: link[1], newPassword: 'another-long-password' } });
    expect(await subjects(forgot.email, 2)).toEqual([reset, changed]);

    const own = await account({ locale });
    expect((await own.call('POST', '/api/profile/password', { currentPassword: password, newPassword: 'another-long-password' })).statusCode).toBe(204);
    expect(await subjects(own.email, 1)).toEqual([changed]);

    const managed = await account({ locale });
    for (const purpose of ['invite', 'reset']) expect((await admin.call('POST', `/api/admin/users/${managed.id}/password-link`, { purpose })).statusCode).toBe(204);
    await admin.call('POST', `/api/admin/users/${managed.id}/reset-password`, { temporaryPassword: 'temporary-password' });
    expect(await subjects(managed.email, 3)).toEqual([invite, reset, changed]);
    await admin.call('PATCH', `/api/admin/users/${managed.id}`, { email: `new-${managed.email}`, firstName: null, lastName: null });
    expect(await subjects(managed.email, 4)).toEqual([invite, reset, changed, emailChanged]);
  });

  it('invites in the chosen language, or in the one of who invites', async () => {
    const admin = await account({ role: 'admin', locale: 'en-GB' });
    const invite = async (locale?: Locale) => {
      const email = `new-${randomUUID()}@example.it`;
      const response = await admin.call('POST', '/api/admin/users', { email, firstName: 'Paperina', ...(locale && { locale }) });
      expect(response.json()).toMatchObject({ inviteSent: true });
      const stored = (await pool.query<{ locale: string }>('SELECT s.locale FROM user_settings s JOIN users u ON u.id=s.user_id WHERE u.email=$1', [email])).rows[0]!.locale;
      return { stored, text: (await mailsTo(email))[0]!.text };
    };
    const italian = await invite('it-IT');
    expect(italian.stored).toBe('it-IT');
    expect(italian.text).toContain('Ciao Paperina,');
    expect(italian.text).not.toContain('lang=');
    const same = await invite();
    expect(same.stored).toBe('en-GB');
    expect(same.text).toMatch(/Hi Paperina,[\s\S]*&lang=en/);
  });

  it('sends the reminders in the language of each account', async () => {
    const italian = await account();
    const english = await account({ locale: 'en-GB' });
    const now = new Date('2026-12-21T09:30:00.000Z');
    for (const user of [italian, english]) {
      await pool.query(`UPDATE users SET created_at='2026-01-01' WHERE id=$1`, [user.id]);
      await pool.query('UPDATE user_settings SET notify_stale_reminder=true,notify_planned_due=true WHERE user_id=$1', [user.id]);
      const bucket = (await pool.query<{ id: string }>(
        `INSERT INTO buckets(user_id,name,type,icon,color,update_reminder_months,update_reminder_start_on,created_at) VALUES($1,'Casa','spending','wallet','#3B82F6',3,'2026-12-01','2026-01-01') RETURNING id`, [user.id])).rows[0]!.id;
      await pool.query(
        `INSERT INTO planned_expenses(user_id,bucket_id,name,amount_cents,amount_mode,frequency,due_rule,due_day,start_month) VALUES($1,$2,'Mutuo',50000,'fixed','monthly','exact',23,'2026-12-01')`, [user.id, bucket]);
    }
    const { createMailer } = await import('../../src/services/mailer.js');
    const { loadConfig } = await import('../../src/config.js');
    const log = { error: () => {}, warn: () => {}, info: () => {} } as never;
    const deps = { db: pool, mailer: createMailer(loadConfig(), log), log, appOrigin: 'https://worth.example.it', now };
    const { findStaleReminderRecipients, staleReminderEmail } = await import('../../src/services/reminders.js');
    await (await import('../../src/services/plannedDueReminders.js')).runPlannedDueReminders(deps);
    await (await import('../../src/services/balanceReminders.js')).runBalanceReminders(deps);
    const subjects = async (user: { email: string }) => (await mailsTo(user.email, 2)).map((message) => message.subject.replace(' — Worth Split', ''));
    expect(await subjects(italian)).toEqual(['Una spesa in scadenza', 'È ora di aggiornare Casa']);
    expect(await subjects(english)).toEqual(['An expense is due soon', 'Time to update Casa']);
    expect((await mailsTo(english.email, 2))[0]!.text).toContain('Mutuo — Wednesday 23 December');
    // Il promemoria settimanale scriverebbe anche agli account degli altri test: qui basta chi lo riceverebbe.
    const idle = await findStaleReminderRecipients(pool, now, 10_000);
    const subject = (id: string) => staleReminderEmail(idle.find((row) => row.userId === id)!, 'https://worth.example.it').subject;
    expect(subject(italian.id)).toContain('Ricordati di aggiornare');
    expect(subject(english.id)).toContain('Remember to update');
  });

  it('writes its own notes and the CSV in the language of the account, and never rewrites them', async () => {
    const user = await account({ locale: 'en-GB' });
    const bucket = async (name: string) => (await pool.query<{ id: string }>(
      `INSERT INTO buckets(user_id,name,type,icon,color,balance_cents) VALUES($1,$2,'spending','wallet','#3B82F6',10000) RETURNING id`, [user.id, name])).rows[0]!.id;
    const bucketIds = [await bucket('Casa'), await bucket('Viaggi')];
    const rebalance = () => user.call('POST', '/api/rebalances', { bucketIds, targetTotalCents: '10000', idempotencyKey: randomUUID() });
    expect((await rebalance()).statusCode).toBe(201);
    const english = await user.call('POST', '/api/operations/export', {});
    expect(english.headers['content-disposition']).toMatch(/filename="operations-\d{4}-\d\d-\d\d\.csv"/);
    expect(english.body).toMatch(/^\uFEFFDate;Time;Type;Bucket;Amount;Balance after;Note\r\n[^\r]*;Rebalance;(Casa|Viaggi);-?\d+,\d\d;\d+,\d\d;Smart rebalance\r\n/);

    await user.call('PUT', '/api/settings', { ...settings, locale: 'it-IT' });
    const italian = await user.call('POST', '/api/operations/export', {});
    expect(italian.headers['content-disposition']).toContain('filename="movimenti-');
    expect(italian.body).toMatch(/^\uFEFFData;Ora;Tipo;Bucket;Importo;Saldo dopo;Nota\r\n[^\r]*;Ribilanciamento;/);
    expect(italian.body).toContain('Smart rebalance');
  });
});
