import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { pool } from '../db/pool.js';
import { centsSchema } from '../http/validation.js';

const checkInput = z.object({
  institution: z.string().trim().min(1).max(60),
  // null removes the check.
  actualBalanceCents: centsSchema.nullable(),
});

export function registerInstitutionRoutes(app: FastifyInstance): void {
  // Buckets grouped by institution, with the balance read at the institution
  // compared to the sum of its buckets. Every active bucket counts, including
  // those left out of the dashboard total: the money is at the institution
  // anyway. The comparison is read-only and creates no operation. Sums stay
  // in SQL (bigint) and travel as strings.
  app.get('/api/institutions', { preHandler: requireAuth }, async (request) => {
    const result = await pool.query(
      `SELECT b.institution AS name,
              SUM(b.balance_cents)::text AS "balanceCents",
              COUNT(*)::int AS "bucketCount",
              array_agg(b.id ORDER BY b.sort_order, b.created_at) AS "bucketIds",
              c.actual_balance_cents::text AS "actualBalanceCents",
              c.checked_at AS "checkedAt",
              (c.actual_balance_cents - SUM(b.balance_cents))::text AS "differenceCents"
       FROM buckets b
       LEFT JOIN institution_checks c ON c.user_id=b.user_id AND c.institution=b.institution
       WHERE b.user_id=$1 AND b.archived_at IS NULL AND b.institution IS NOT NULL
       GROUP BY b.institution, c.actual_balance_cents, c.checked_at
       ORDER BY MIN(b.sort_order), b.institution`,
      [request.userId],
    );
    return { institutions: result.rows };
  });

  app.put('/api/institutions/check', { preHandler: requireAuth }, async (request, reply) => {
    const input = checkInput.parse(request.body);
    const exists = await pool.query(
      'SELECT 1 FROM buckets WHERE user_id=$1 AND archived_at IS NULL AND institution=$2 LIMIT 1',
      [request.userId, input.institution],
    );
    if (!exists.rowCount) return reply.code(404).send({ error: 'INSTITUTION_NOT_FOUND' });
    if (input.actualBalanceCents === null) {
      await pool.query('DELETE FROM institution_checks WHERE user_id=$1 AND institution=$2', [request.userId, input.institution]);
    } else {
      await pool.query(
        `INSERT INTO institution_checks (user_id, institution, actual_balance_cents, checked_at) VALUES ($1,$2,$3,now())
         ON CONFLICT (user_id, institution) DO UPDATE SET actual_balance_cents=EXCLUDED.actual_balance_cents, checked_at=now()`,
        [request.userId, input.institution, input.actualBalanceCents],
      );
      // When the sums match, the balances of its buckets are confirmed: their update reminders are answered.
      await pool.query(
        `UPDATE buckets SET balance_confirmed_at=now()
         WHERE user_id=$1 AND institution=$2 AND archived_at IS NULL
           AND (SELECT SUM(b.balance_cents) FROM buckets b WHERE b.user_id=$1 AND b.institution=$2 AND b.archived_at IS NULL)=$3::bigint`,
        [request.userId, input.institution, input.actualBalanceCents],
      );
    }
    return reply.code(204).send();
  });
}
