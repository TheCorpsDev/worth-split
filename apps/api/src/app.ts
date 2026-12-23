import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { ZodError } from 'zod';
import type { Config } from './config.js';
import { registerAuth } from './auth.js';
import { registerBucketRoutes } from './routes/buckets.js';
import { registerInstitutionRoutes } from './routes/institutions.js';
import { registerValuationRoutes } from './routes/valuations.js';
import { INSTRUMENT_LOGO_PATH, registerHoldingRoutes } from './routes/holdings.js';
import { registerOperationRoutes } from './routes/operations.js';
import { registerTemplateRoutes } from './routes/templates.js';
import { registerSettingsRoutes } from './routes/settings.js';
import { registerBackupRoutes } from './routes/backup.js';
import { registerPinRoutes } from './routes/pin.js';
import { registerProfileRoutes } from './routes/profile.js';
import { registerAdminUserRoutes } from './routes/adminUsers.js';
import { registerPlannedExpenseRoutes } from './routes/plannedExpenses.js';
import { pool } from './db/pool.js';
import { registerOperationLogging } from './observability/operationLogging.js';
import { isDataException } from './http/errors.js';
import { startSystemTelemetry } from './observability/systemSnapshot.js';
import { createMailer, withMailTelemetry } from './services/mailer.js';
import { setEmailBrandOrigin } from './services/passwordLinks.js';
import { registerClientErrorRoutes } from './routes/clientErrors.js';
import { registerNotificationRoutes } from './routes/notifications.js';
import { startReminderJob } from './services/reminderJob.js';
import { startPriceJob } from './services/priceJob.js';

// Fastify accepts a hop count at runtime but its typings do not, so a hop
// count is expressed as the equivalent proxy-addr trust function.
export const trustProxyOption = (trust: Config['TRUST_PROXY']) =>
  typeof trust === 'number' ? (_address: string, hop: number) => hop < trust : trust;

export async function buildApp(config: Config, options: { logger?: boolean; reminders?: boolean } = {}) {
  const app = Fastify({ logger: options.logger ?? true, trustProxy: trustProxyOption(config.TRUST_PROXY), bodyLimit: 2 * 1024 * 1024 });
  await app.register(cookie, { secret: config.SESSION_SECRET });
  await app.register(cors, { origin: config.APP_ORIGIN, credentials: true });
  await app.register(rateLimit, {
    max: 120,
    timeWindow: '1 minute',
    errorResponseBuilder: (_request, context) => ({ statusCode: context.statusCode, code: 'RATE_LIMITED', message: 'Rate limit exceeded' }),
  });
  const telemetry = registerOperationLogging(app, config);
  // API responses carry private financial data: browsers and intermediate
  // proxies must never store them.
  app.addHook('onSend', async (request, reply, payload) => {
    const publicImage = request.routeOptions.url === INSTRUMENT_LOGO_PATH && reply.statusCode === 200;
    if (request.url.startsWith('/api/') && !publicImage) reply.header('cache-control', 'no-store');
    return payload;
  });
  app.get('/health', async (_request, reply) => {
    try { await pool.query('SELECT 1'); return { status: 'ok' }; }
    catch { return reply.code(503).send({ status: 'unavailable' }); }
  });
  const mailer = withMailTelemetry(createMailer(config, app.log), telemetry);
  setEmailBrandOrigin(config.APP_ORIGIN);
  registerAuth(app, config, mailer);
  registerBucketRoutes(app);
  registerInstitutionRoutes(app);
  registerValuationRoutes(app);
  registerHoldingRoutes(app);
  registerOperationRoutes(app);
  registerTemplateRoutes(app);
  registerSettingsRoutes(app);
  registerNotificationRoutes(app, mailer);
  // Only the real server runs the periodic jobs; tests build the app without it.
  if (options.reminders) {
    let stop = () => {};
    let stopPrices = () => {};
    let stopTelemetry = () => {};
    app.addHook('onReady', async () => {
      stop = startReminderJob({ db: pool, mailer, log: app.log, appOrigin: config.APP_ORIGIN, telemetry });
      stopPrices = startPriceJob({ db: pool, log: app.log, telemetry });
      stopTelemetry = startSystemTelemetry({ db: pool, log: app.log, telemetry, version: config.APP_REVISION?.slice(0, 7) ?? null });
    });
    app.addHook('onClose', async () => { stop(); stopPrices(); stopTelemetry(); });
  }
  registerBackupRoutes(app);
  registerProfileRoutes(app, mailer);
  registerPinRoutes(app, config);
  registerClientErrorRoutes(app, telemetry);
  registerAdminUserRoutes(app, { mailer, appOrigin: config.APP_ORIGIN });
  registerPlannedExpenseRoutes(app);
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      request.operationErrorCode = 'VALIDATION_ERROR';
      request.operationErrorClass = 'ValidationError';
      return reply.code(400).send({ error: 'VALIDATION_ERROR', details: error.issues });
    }
    if (isDataException(error)) {
      request.operationErrorCode = 'INVALID_INPUT';
      request.operationErrorClass = 'DatabaseDataError';
      return reply.code(400).send({ error: 'INVALID_INPUT' });
    }
    if ((error as any).code === '23505') {
      request.operationErrorCode = 'ALREADY_EXISTS';
      request.operationErrorClass = 'DatabaseConstraintError';
      return reply.code(409).send({ error: 'ALREADY_EXISTS' });
    }
    const httpError = error as { statusCode?: number; code?: string };
    if (httpError.statusCode && httpError.statusCode >= 400 && httpError.statusCode < 500) {
      request.operationErrorCode = httpError.code ?? 'BAD_REQUEST';
      request.operationErrorClass = 'HttpError';
      return reply.code(httpError.statusCode).send({ error: httpError.code ?? 'BAD_REQUEST' });
    }
    request.operationErrorCode = 'INTERNAL_ERROR';
    request.operationErrorClass = error instanceof Error ? error.constructor.name : 'UnknownError';
    const sqlState = (error as { code?: unknown }).code;
    if (typeof sqlState === 'string' && /^[0-9A-Z]{5}$/.test(sqlState)) request.operationSqlState = sqlState;
    app.log.error(error);
    return reply.code(500).send({ error: 'INTERNAL_ERROR' });
  });
  return app;
}
