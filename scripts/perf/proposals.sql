-- Prototipi delle correzioni proposte, da confrontare con le query attuali (SOLO SQL, nessuna modifica all'app).
-- Per ogni coppia verifica che il risultato sia identico e confronta i tempi.
--   docker exec -i ws-perf-db psql -U perf -d perf -v uid=<uuid> -v bid=<uuid> -f - < scripts/perf/proposals.sql
\set ON_ERROR_STOP off
\pset pager off
\timing on
SET TIME ZONE 'UTC';

\echo '######## A. GET /api/operations — pagina: prima si prende la pagina dall''indice, poi si leggono le voci'
\echo '--- attuale'
CREATE TEMP TABLE a_old AS
SELECT o.id, o.kind, o.note, o.occurred_at AS "occurredAt",
  json_agg(json_build_object('bucketId', b.id, 'bucketName', b.name, 'bucketIcon', b.icon, 'bucketType', b.type,
    'amountCents', e.amount_cents::text, 'balanceAfterCents', e.balance_after_cents::text) ORDER BY e.id) AS entries
FROM operations o JOIN operation_entries e ON e.operation_id=o.id JOIN buckets b ON b.id=e.bucket_id
WHERE o.user_id=:'uid'::uuid
GROUP BY o.id ORDER BY o.occurred_at DESC, o.id DESC LIMIT 31 OFFSET 0;
\echo '--- proposta'
CREATE TEMP TABLE a_new AS
SELECT o.id, o.kind, o.note, o.occurred_at AS "occurredAt", x.entries
FROM (SELECT id, kind, note, occurred_at FROM operations WHERE user_id=:'uid'::uuid ORDER BY occurred_at DESC, id DESC LIMIT 31 OFFSET 0) o
CROSS JOIN LATERAL (
  SELECT json_agg(json_build_object('bucketId', b.id, 'bucketName', b.name, 'bucketIcon', b.icon, 'bucketType', b.type,
    'amountCents', e.amount_cents::text, 'balanceAfterCents', e.balance_after_cents::text) ORDER BY e.id) AS entries
  FROM operation_entries e JOIN buckets b ON b.id=e.bucket_id WHERE e.operation_id=o.id) x
WHERE x.entries IS NOT NULL
ORDER BY o.occurred_at DESC, o.id DESC;
SELECT (SELECT jsonb_agg(to_jsonb(t) ORDER BY "occurredAt" DESC, id DESC) FROM a_old t) = (SELECT jsonb_agg(to_jsonb(t) ORDER BY "occurredAt" DESC, id DESC) FROM a_new t) AS identico_operations_pagina;
\echo '--- tempo della sola proposta, in EXPLAIN ANALYZE'
EXPLAIN (ANALYZE, BUFFERS, SUMMARY ON)
SELECT o.id, o.kind, o.note, o.occurred_at AS "occurredAt", x.entries
FROM (SELECT id, kind, note, occurred_at FROM operations WHERE user_id=:'uid'::uuid ORDER BY occurred_at DESC, id DESC LIMIT 31 OFFSET 0) o
CROSS JOIN LATERAL (
  SELECT json_agg(json_build_object('bucketId', b.id, 'bucketName', b.name, 'bucketIcon', b.icon, 'bucketType', b.type,
    'amountCents', e.amount_cents::text, 'balanceAfterCents', e.balance_after_cents::text) ORDER BY e.id) AS entries
  FROM operation_entries e JOIN buckets b ON b.id=e.bucket_id WHERE e.operation_id=o.id) x
ORDER BY o.occurred_at DESC, o.id DESC;

\echo '######## A2. anni disponibili e filtro mese con intervalli (usano l''indice)'
\echo '--- attuale: filtro anno+mese'
CREATE TEMP TABLE a2_old AS
SELECT o.id FROM operations o WHERE o.user_id=:'uid'::uuid
  AND EXTRACT(YEAR FROM o.occurred_at AT TIME ZONE 'Europe/Rome') = EXTRACT(YEAR FROM now())-2
  AND EXTRACT(MONTH FROM o.occurred_at AT TIME ZONE 'Europe/Rome') = 6 ORDER BY o.occurred_at DESC, o.id DESC;
\echo '--- proposta: intervallo [inizio mese, inizio mese successivo) in Europe/Rome'
CREATE TEMP TABLE a2_new AS
SELECT o.id FROM operations o WHERE o.user_id=:'uid'::uuid
  AND o.occurred_at >= make_timestamptz((EXTRACT(YEAR FROM now())-2)::int, 6, 1, 0, 0, 0, 'Europe/Rome')
  AND o.occurred_at <  make_timestamptz((EXTRACT(YEAR FROM now())-2)::int, 6, 1, 0, 0, 0, 'Europe/Rome') + interval '1 month'
ORDER BY o.occurred_at DESC, o.id DESC;
SELECT (SELECT array_agg(id ORDER BY id) FROM a2_old) = (SELECT array_agg(id ORDER BY id) FROM a2_new) AS identico_filtro_mese, (SELECT count(*) FROM a2_new) AS righe;
\echo '--- anni disponibili: attuale (DISTINCT su tutte le operazioni)'
CREATE TEMP TABLE y_old AS SELECT DISTINCT EXTRACT(YEAR FROM occurred_at AT TIME ZONE 'Europe/Rome')::integer AS year FROM operations WHERE user_id=:'uid'::uuid;
\echo '--- anni disponibili: proposta (min/max dall''indice + EXISTS per anno)'
CREATE TEMP TABLE y_new AS
WITH r AS (SELECT EXTRACT(YEAR FROM (SELECT MIN(occurred_at) FROM operations WHERE user_id=:'uid'::uuid) AT TIME ZONE 'Europe/Rome')::int AS lo,
                  EXTRACT(YEAR FROM (SELECT MAX(occurred_at) FROM operations WHERE user_id=:'uid'::uuid) AT TIME ZONE 'Europe/Rome')::int AS hi)
SELECT y AS year FROM r, generate_series(r.lo, r.hi) y
WHERE EXISTS (SELECT 1 FROM operations o WHERE o.user_id=:'uid'::uuid
  AND o.occurred_at >= make_timestamptz(y,1,1,0,0,0,'Europe/Rome') AND o.occurred_at < make_timestamptz(y+1,1,1,0,0,0,'Europe/Rome'));
SELECT (SELECT array_agg(year ORDER BY year) FROM y_old) = (SELECT array_agg(year ORDER BY year) FROM y_new) AS identico_anni;

\echo '######## B. GET /api/trends — una sola passata sugli ultimi 36 mesi invece di una SUM per ogni mese x bucket'
\echo '--- attuale'
CREATE TEMP TABLE t_old AS
WITH first_month AS (SELECT date_trunc('month', MIN(occurred_at)) AS value FROM operations WHERE user_id=:'uid'::uuid),
months AS (SELECT generate_series(GREATEST((SELECT value FROM first_month), date_trunc('month', now()) - interval '35 months'), date_trunc('month', now()), interval '1 month') AS month_start)
SELECT to_char(months.month_start, 'YYYY-MM') AS month,
       COALESCE(json_agg(json_build_object('id', b.id, 'balanceCents', (b.balance_cents - COALESCE((
           SELECT SUM(e.amount_cents) FROM operation_entries e JOIN operations o ON o.id=e.operation_id
           WHERE e.bucket_id=b.id AND o.user_id=:'uid'::uuid AND o.occurred_at >= months.month_start + interval '1 month'), 0))::text) ORDER BY b.sort_order) FILTER (WHERE b.id IS NOT NULL), '[]') AS buckets
FROM months LEFT JOIN buckets b ON b.user_id=:'uid'::uuid AND b.archived_at IS NULL AND b.created_at < months.month_start + interval '1 month'
GROUP BY months.month_start ORDER BY months.month_start;
\echo '--- proposta'
CREATE TEMP TABLE t_new AS
WITH first_month AS (SELECT date_trunc('month', MIN(occurred_at)) AS value FROM operations WHERE user_id=:'uid'::uuid),
months AS (SELECT generate_series(GREATEST((SELECT value FROM first_month), date_trunc('month', now()) - interval '35 months'), date_trunc('month', now()), interval '1 month') AS month_start),
deltas AS MATERIALIZED (
  -- Solo le operazioni che cadono dopo il primo mese del grafico: tutto il resto dello storico non serve.
  SELECT e.bucket_id, date_trunc('month', o.occurred_at) AS m, SUM(e.amount_cents) AS delta
  FROM operations o JOIN operation_entries e ON e.operation_id=o.id
  WHERE o.user_id=:'uid'::uuid AND o.occurred_at >= (SELECT MIN(month_start) FROM months) + interval '1 month'
  GROUP BY e.bucket_id, date_trunc('month', o.occurred_at))
SELECT to_char(months.month_start, 'YYYY-MM') AS month,
       COALESCE(json_agg(json_build_object('id', b.id, 'balanceCents', (b.balance_cents - COALESCE((
           SELECT SUM(d.delta) FROM deltas d WHERE d.bucket_id=b.id AND d.m > months.month_start), 0))::text) ORDER BY b.sort_order) FILTER (WHERE b.id IS NOT NULL), '[]') AS buckets
FROM months LEFT JOIN buckets b ON b.user_id=:'uid'::uuid AND b.archived_at IS NULL AND b.created_at < months.month_start + interval '1 month'
GROUP BY months.month_start ORDER BY months.month_start;
SELECT (SELECT jsonb_agg(to_jsonb(t) ORDER BY month) FROM t_old t) = (SELECT jsonb_agg(to_jsonb(t) ORDER BY month) FROM t_new t) AS identico_trends;

\echo '######## C. GET /api/dashboard — variazione del mese: si parte dalle operazioni del mese (indice utente+data)'
\echo '--- attuale (per ogni bucket scorre TUTTE le sue voci)'
CREATE TEMP TABLE d_old AS
SELECT b.id, COALESCE((SELECT SUM(e.amount_cents) FROM operation_entries e JOIN operations o ON o.id=e.operation_id
                       WHERE e.bucket_id=b.id AND o.occurred_at >= date_trunc('month', now())),0)::text AS m
FROM buckets b WHERE b.user_id=:'uid'::uuid AND b.archived_at IS NULL;
\echo '--- proposta'
CREATE TEMP TABLE d_new AS
SELECT b.id, COALESCE(c.delta,0)::text AS m
FROM buckets b
LEFT JOIN (SELECT e.bucket_id, SUM(e.amount_cents) AS delta
           FROM operations o JOIN operation_entries e ON e.operation_id=o.id
           WHERE o.user_id=:'uid'::uuid AND o.occurred_at >= date_trunc('month', now()) GROUP BY e.bucket_id) c ON c.bucket_id=b.id
WHERE b.user_id=:'uid'::uuid AND b.archived_at IS NULL;
SELECT (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM d_old t) = (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM d_new t) AS identico_dashboard;

-- D. (export backup) provata una variante con LATERAL: più lenta dell'attuale (1,2 s contro 0,6 s a 100k operazioni), quindi scartata.
