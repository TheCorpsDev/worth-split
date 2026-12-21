-- Piani di esecuzione delle query più sospette dell'API, per l'utente "pesante".
-- Uso:
--   docker exec -i ws-perf-db psql -U perf -d perf -v uid=<uuid utente> -v bid=<uuid bucket> -f - < scripts/perf/explain.sql
-- Le query sono copie di quelle in apps/api/src/routes/*.ts con i parametri sostituiti da :'uid' / :'bid'.
\set ON_ERROR_STOP off
\pset pager off
SET statement_timeout = '120s';
SET TIME ZONE 'UTC';

\echo '=== 1. GET /api/operations — pagina (join + json_agg + GROUP BY prima del LIMIT)'
EXPLAIN (ANALYZE, BUFFERS)
SELECT o.id, o.kind, o.note, o.occurred_at AS "occurredAt",
  json_agg(json_build_object('bucketId', b.id, 'bucketName', b.name, 'bucketIcon', b.icon, 'bucketType', b.type,
    'amountCents', e.amount_cents::text, 'balanceAfterCents', e.balance_after_cents::text) ORDER BY e.id) AS entries
FROM operations o JOIN operation_entries e ON e.operation_id=o.id JOIN buckets b ON b.id=e.bucket_id
WHERE o.user_id=:'uid'::uuid AND (NULL::uuid IS NULL OR EXISTS (SELECT 1 FROM operation_entries x WHERE x.operation_id=o.id AND x.bucket_id=NULL::uuid))
  AND (NULL::integer IS NULL OR EXTRACT(YEAR FROM o.occurred_at AT TIME ZONE 'Europe/Rome') = NULL::integer)
  AND (NULL::integer IS NULL OR EXTRACT(MONTH FROM o.occurred_at AT TIME ZONE 'Europe/Rome') = NULL::integer)
GROUP BY o.id ORDER BY o.occurred_at DESC, o.id DESC LIMIT 31 OFFSET 0;

\echo '=== 2. GET /api/operations — filtro per bucket'
EXPLAIN (ANALYZE, BUFFERS)
SELECT o.id, o.kind, o.note, o.occurred_at AS "occurredAt",
  json_agg(json_build_object('bucketId', b.id, 'bucketName', b.name, 'bucketIcon', b.icon, 'bucketType', b.type,
    'amountCents', e.amount_cents::text, 'balanceAfterCents', e.balance_after_cents::text) ORDER BY e.id) AS entries
FROM operations o JOIN operation_entries e ON e.operation_id=o.id JOIN buckets b ON b.id=e.bucket_id
WHERE o.user_id=:'uid'::uuid AND (:'bid'::uuid IS NULL OR EXISTS (SELECT 1 FROM operation_entries x WHERE x.operation_id=o.id AND x.bucket_id=:'bid'::uuid))
GROUP BY o.id ORDER BY o.occurred_at DESC, o.id DESC LIMIT 31 OFFSET 0;

\echo '=== 3. GET /api/operations — filtro anno/mese (EXTRACT … AT TIME ZONE non usa l''indice)'
EXPLAIN (ANALYZE, BUFFERS)
SELECT o.id, o.kind, o.note, o.occurred_at AS "occurredAt",
  json_agg(json_build_object('bucketId', b.id, 'amountCents', e.amount_cents::text) ORDER BY e.id) AS entries
FROM operations o JOIN operation_entries e ON e.operation_id=o.id JOIN buckets b ON b.id=e.bucket_id
WHERE o.user_id=:'uid'::uuid
  AND EXTRACT(YEAR FROM o.occurred_at AT TIME ZONE 'Europe/Rome') = EXTRACT(YEAR FROM now())-2
  AND EXTRACT(MONTH FROM o.occurred_at AT TIME ZONE 'Europe/Rome') = 6
GROUP BY o.id ORDER BY o.occurred_at DESC, o.id DESC LIMIT 31 OFFSET 0;

\echo '=== 4. GET /api/operations — offset profondo (OFFSET 20000)'
EXPLAIN (ANALYZE, BUFFERS)
SELECT o.id, o.kind, o.note, o.occurred_at AS "occurredAt",
  json_agg(json_build_object('bucketId', b.id, 'amountCents', e.amount_cents::text) ORDER BY e.id) AS entries
FROM operations o JOIN operation_entries e ON e.operation_id=o.id JOIN buckets b ON b.id=e.bucket_id
WHERE o.user_id=:'uid'::uuid
GROUP BY o.id ORDER BY o.occurred_at DESC, o.id DESC LIMIT 31 OFFSET 20000;

\echo '=== 5. GET /api/operations — anni disponibili (DISTINCT su tutte le operazioni)'
EXPLAIN (ANALYZE, BUFFERS)
SELECT DISTINCT EXTRACT(YEAR FROM occurred_at AT TIME ZONE 'Europe/Rome')::integer AS year
FROM operations WHERE user_id=:'uid'::uuid ORDER BY year DESC;

\echo '=== 6. GET /api/trends — SUM correlata per mese x bucket'
EXPLAIN (ANALYZE, BUFFERS)
WITH first_month AS (
  SELECT date_trunc('month', MIN(occurred_at)) AS value FROM operations WHERE user_id=:'uid'::uuid
), months AS (
  SELECT generate_series(
    GREATEST((SELECT value FROM first_month), date_trunc('month', now()) - interval '35 months'),
    date_trunc('month', now()), interval '1 month') AS month_start
)
SELECT to_char(months.month_start, 'YYYY-MM') AS month,
       COALESCE(json_agg(json_build_object(
         'id', b.id, 'name', b.name, 'type', b.type, 'color', b.color, 'includeInTotal', b.include_in_total,
         'balanceCents', (b.balance_cents - COALESCE((
           SELECT SUM(e.amount_cents)
           FROM operation_entries e JOIN operations o ON o.id=e.operation_id
           WHERE e.bucket_id=b.id AND o.user_id=:'uid'::uuid
             AND o.occurred_at >= months.month_start + interval '1 month'
         ), 0))::text
       ) ORDER BY b.sort_order) FILTER (WHERE b.id IS NOT NULL), '[]') AS buckets
FROM months LEFT JOIN buckets b ON b.user_id=:'uid'::uuid AND b.archived_at IS NULL
  AND b.created_at < months.month_start + interval '1 month'
GROUP BY months.month_start ORDER BY months.month_start;

\echo '=== 7. GET /api/dashboard — saldo + variazione del mese + spese pianificate, per bucket'
EXPLAIN (ANALYZE, BUFFERS)
WITH current_month AS (SELECT date_trunc('month',now() AT TIME ZONE 'Europe/Rome')::date AS value)
SELECT b.id,b.name,b.balance_cents::text AS "balanceCents",
       COALESCE((SELECT SUM(e.amount_cents) FROM operation_entries e JOIN operations o ON o.id=e.operation_id
                 WHERE e.bucket_id=b.id AND o.occurred_at >= date_trunc('month', now())),0)::text AS "monthlyChangeCents"
       ,COALESCE((
         SELECT SUM(GREATEST(COALESCE(o.amount_cents,p.amount_cents)-COALESCE(payments.amount_cents,0),0))
         FROM planned_expenses p
         LEFT JOIN planned_expense_occurrences o ON o.planned_expense_id=p.id AND o.user_id=p.user_id AND o.period=current_month.value
         LEFT JOIN LATERAL (SELECT COALESCE(SUM(pp.amount_cents),0) AS amount_cents FROM planned_expense_payments pp WHERE pp.occurrence_id=o.id AND pp.user_id=p.user_id) payments ON TRUE
         LEFT JOIN LATERAL (SELECT included_in_estimated_total FROM planned_expense_estimated_total_visibility
                            WHERE planned_expense_id=p.id AND user_id=p.user_id AND effective_month<=current_month.value
                            ORDER BY effective_month DESC LIMIT 1) visibility ON TRUE
         WHERE p.user_id=b.user_id AND p.bucket_id=b.id AND p.archived_at IS NULL
           AND COALESCE(visibility.included_in_estimated_total,true) AND COALESCE(o.status,'open')='open'
           AND ((p.frequency='monthly' AND p.start_month<=current_month.value
                 AND (p.duration_months IS NULL OR (p.start_month+(p.duration_months||' months')::interval)::date>current_month.value))
             OR (p.frequency='once' AND p.start_month=current_month.value))
       ),0)::text AS "plannedExpenseCents"
FROM buckets b CROSS JOIN current_month WHERE b.user_id=:'uid'::uuid AND b.archived_at IS NULL ORDER BY b.sort_order;

\echo '=== 7b. dashboard — solo la variazione mensile, isolata'
EXPLAIN (ANALYZE, BUFFERS)
SELECT b.id, COALESCE((SELECT SUM(e.amount_cents) FROM operation_entries e JOIN operations o ON o.id=e.operation_id
                 WHERE e.bucket_id=b.id AND o.occurred_at >= date_trunc('month', now())),0)::text
FROM buckets b WHERE b.user_id=:'uid'::uuid AND b.archived_at IS NULL;

\echo '=== 8. GET /api/planned-expenses — elenco attivo del mese'
EXPLAIN (ANALYZE, BUFFERS)
SELECT p.id,p.name,o.amount_cents::text,COALESCE(o.status,'open') AS status,COALESCE(SUM(pp.amount_cents),0)::text,COUNT(pp.id)::integer,COALESCE(v.included_in_estimated_total,true)
FROM planned_expenses p
JOIN buckets b ON b.id=p.bucket_id AND b.user_id=p.user_id
LEFT JOIN planned_expense_occurrences o ON o.planned_expense_id=p.id AND o.user_id=p.user_id AND o.period=date_trunc('month',now())::date
LEFT JOIN planned_expense_payments pp ON pp.occurrence_id=o.id AND pp.user_id=p.user_id
LEFT JOIN LATERAL (SELECT included_in_estimated_total FROM planned_expense_estimated_total_visibility
                   WHERE planned_expense_id=p.id AND user_id=p.user_id AND effective_month <= date_trunc('month',now())::date
                   ORDER BY effective_month DESC LIMIT 1) v ON TRUE
WHERE p.user_id=:'uid'::uuid AND (o.id IS NOT NULL OR (p.archived_at IS NULL AND (p.frequency='monthly' AND p.start_month <= date_trunc('month',now())::date)))
GROUP BY p.id,b.id,o.id,v.included_in_estimated_total ORDER BY p.name,p.id;

\echo '=== 9. archiveFinishedPlans — UPDATE eseguito a OGNI lettura delle spese pianificate (annullato con ROLLBACK)'
BEGIN;
EXPLAIN (ANALYZE, BUFFERS)
UPDATE planned_expenses p SET archived_at=now(),updated_at=now()
WHERE p.user_id=:'uid'::uuid AND p.archived_at IS NULL AND (
  (p.frequency='once' AND (p.start_month < date_trunc('month',CURRENT_DATE)::date
    OR EXISTS(SELECT 1 FROM planned_expense_occurrences o WHERE o.planned_expense_id=p.id AND o.user_id=p.user_id AND o.status='completed')))
  OR (p.frequency='monthly' AND p.duration_months IS NOT NULL AND (
    (p.start_month + (p.duration_months || ' months')::interval)::date <= date_trunc('month',CURRENT_DATE)::date
    OR EXISTS(SELECT 1 FROM planned_expense_occurrences o WHERE o.planned_expense_id=p.id AND o.user_id=p.user_id
              AND o.period=(p.start_month + ((p.duration_months - 1) || ' months')::interval)::date AND o.status='completed')
    OR (p.amount_mode='fixed' AND (SELECT COUNT(*) FROM planned_expense_occurrences o WHERE o.planned_expense_id=p.id AND o.user_id=p.user_id AND o.status='completed') >= p.duration_months))));
ROLLBACK;

\echo '=== 10. GET /api/admin/users — nessuna paginazione'
EXPLAIN (ANALYZE, BUFFERS)
SELECT id,email,role,first_name,last_name,gender,is_active,must_change_password,created_at FROM users ORDER BY created_at,id;

\echo '=== 11. autenticazione (ogni richiesta)'
EXPLAIN (ANALYZE, BUFFERS)
SELECT u.id,u.role,u.must_change_password FROM sessions s JOIN users u ON u.id=s.user_id
WHERE s.token_hash=ANY(ARRAY['x']::text[]) AND s.expires_at>now() AND u.is_active=true;

\echo '=== 12. outbox del log operazioni — INSERT per ogni risposta'
BEGIN;
EXPLAIN (ANALYZE, BUFFERS) INSERT INTO operation_log_outbox(document) VALUES ('{"a":1}'::jsonb);
ROLLBACK;

\echo '=== 13. import/export — export operazioni (GROUP BY su tutto lo storico)'
EXPLAIN (ANALYZE, BUFFERS)
SELECT o.id AS "legacyId",o.kind,o.note,o.idempotency_key AS "idempotencyKey",o.occurred_at AS "occurredAt",o.created_at AS "createdAt",
       json_agg(json_build_object('bucketLegacyId',e.bucket_id,'amountCents',e.amount_cents::text,'balanceAfterCents',e.balance_after_cents::text) ORDER BY e.id) AS entries
FROM operations o JOIN operation_entries e ON e.operation_id=o.id
WHERE o.user_id=:'uid'::uuid GROUP BY o.id ORDER BY o.occurred_at,o.id;
