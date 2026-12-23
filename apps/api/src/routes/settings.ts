import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { pool } from '../db/pool.js';
import { positiveCentsSchema } from '../http/validation.js';
import { localeSchema } from '../i18n/locale.js';

const settings = z.object({
  theme: z.enum(['light', 'dark', 'system']),
  hideAmounts: z.boolean(),
  quickAmountsCents: z.array(positiveCentsSchema).min(1).max(8),
  // Assente = invariata: una versione dell'app che non la conosce non la cambia.
  locale: localeSchema.optional(),
});
const settingsFields = `currency,locale,theme,hide_amounts AS "hideAmounts",quick_amounts_cents::text[] AS "quickAmountsCents"`;

export function registerSettingsRoutes(app: FastifyInstance): void {
  app.get('/api/settings', { preHandler: requireAuth }, async (request) => {
    const result = await pool.query(`SELECT ${settingsFields} FROM user_settings WHERE user_id=$1`, [request.userId]);
    return { settings: result.rows[0] };
  });
  app.put('/api/settings', { preHandler: requireAuth }, async (request) => {
    const input = settings.parse(request.body);
    const result = await pool.query(
      `UPDATE user_settings SET theme=$1,hide_amounts=$2,quick_amounts_cents=$3::bigint[],locale=COALESCE($5,locale),updated_at=now()
       WHERE user_id=$4 RETURNING ${settingsFields}`,
      [input.theme, input.hideAmounts, input.quickAmountsCents, request.userId, input.locale ?? null],
    );
    return { settings: result.rows[0] };
  });
}
