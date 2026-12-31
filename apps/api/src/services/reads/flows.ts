import type { FlowChoice } from '../../domain/flows.js';
import type { MovementKind } from './movements.js';
import type { ReadDb } from './db.js';
import { oldestTrendMonth } from './trends.js';

/**
 * L'unica regola su come si conta un movimento, sul suo importo netto: ciò che si
 * sposta solo tra bucket fa zero e non cambia nessun totale. La scelta del
 * proprietario viene prima; altrimenti i soldi usciti sono una spesa e quelli
 * entrati un'entrata, tranne le correzioni e gli annullamenti di una spesa
 * prevista, che restituiscono parte di quanto speso. Va letta con il movimento
 * come `m`, la sua scelta come `c` e il pagamento previsto come `pp`.
 */
const countsAsColumn = `CASE
       WHEN c.counts_as='none' THEN 'none'
       WHEN m.net<0 THEN 'expense'
       ELSE COALESCE(c.counts_as, CASE WHEN pp.id IS NULL THEN 'income' ELSE 'expense' END) END`;

/**
 * Quanto di un movimento conta, guardando solo i bucket mostrati in Andamento: la
 * loro parte (`shown`), ma mai oltre il netto né di segno opposto. Il resto della
 * loro parte è solo passato tra un bucket mostrato e uno no: non è un'entrata né
 * una spesa, ma cambia quanto risulta da parte.
 */
const countedAmountColumn = `CASE WHEN m.net>0 THEN GREATEST(0,LEAST(m.shown,m.net)) ELSE LEAST(0,GREATEST(m.shown,m.net)) END`;

/** Importi netti; le uscite sono positive, o negative quando i rimborsi superano quanto speso. */
export type MonthlyFlow = {
  month: string;
  incomeCents: string;
  expenseCents: string;
  /** Passati tra i bucket mostrati e quelli non mostrati: positivi se arrivati, negativi se andati via. */
  movedCents: string;
  /** Lo leggono solo le app rimaste aperte dalla versione precedente. */
  outsideTotalCents: string;
  /** Movimenti che il proprietario non vuole contare, per segno. */
  uncountedIn: { count: number; cents: string };
  uncountedOut: { count: number; cents: string };
};

/** Entrate e uscite di ogni mese con movimenti, nei bucket mostrati in Andamento: anche esclusi dal totale ed eliminati. */
export async function readFlows(db: ReadDb, userId: string): Promise<MonthlyFlow[]> {
  const result = await db.query<MonthlyFlow>(
    `WITH moved AS (
       SELECT o.id, date_trunc('month', o.occurred_at) AS month_start, SUM(e.amount_cents) AS net,
              COALESCE(SUM(e.amount_cents) FILTER (WHERE b.in_trends), 0) AS shown,
              COALESCE(SUM(e.amount_cents) FILTER (WHERE b.in_trends AND NOT b.include_in_total), 0) AS outside
       FROM operations o JOIN operation_entries e ON e.operation_id=o.id JOIN buckets b ON b.id=e.bucket_id
       WHERE o.user_id=$1 AND o.occurred_at >= ${oldestTrendMonth}
       GROUP BY o.id
     ), counted AS (
       SELECT m.month_start, m.shown, m.outside, ${countedAmountColumn} AS amount, ${countsAsColumn} AS counts_as
       FROM moved m
       LEFT JOIN operation_flow_choices c ON c.operation_id=m.id
       LEFT JOIN planned_expense_payments pp ON pp.operation_id=m.id
     )
     SELECT to_char(month_start, 'YYYY-MM') AS month,
            COALESCE(SUM(amount) FILTER (WHERE counts_as='income'), 0)::text AS "incomeCents",
            COALESCE(-SUM(amount) FILTER (WHERE counts_as='expense'), 0)::text AS "expenseCents",
            SUM(shown-amount)::text AS "movedCents",
            COALESCE(SUM(outside) FILTER (WHERE counts_as<>'none'), 0)::text AS "outsideTotalCents",
            json_build_object('count', COUNT(*) FILTER (WHERE counts_as='none' AND amount>0),
              'cents', COALESCE(SUM(amount) FILTER (WHERE counts_as='none' AND amount>0), 0)::text) AS "uncountedIn",
            json_build_object('count', COUNT(*) FILTER (WHERE counts_as='none' AND amount<0),
              'cents', COALESCE(SUM(amount) FILTER (WHERE counts_as='none' AND amount<0), 0)::text) AS "uncountedOut"
     FROM counted GROUP BY month_start ORDER BY month_start`,
    [userId],
  );
  return result.rows;
}

export type FlowMovement = {
  id: string;
  /** Giorno del calendario italiano, AAAA-MM-GG. */
  day: string;
  kind: MovementKind;
  note: string | null;
  /** La spesa prevista che paga, corregge o annulla. */
  plannedExpense: string | null;
  amountCents: string;
  /** Null quando i bucket mostrati sono più di uno. */
  bucketName: string | null;
  bucketCount: number;
  countsAs: FlowChoice;
  /** Ciò che ha scelto il proprietario; null finché vale la regola di partenza. */
  choice: FlowChoice | null;
};
export type FlowSide = 'income' | 'expense';
export type FlowSearch = {
  side: FlowSide;
  /** Mesi AAAA-MM, compresi entrambi. */
  from: string; to: string;
  /** `counted` e `uncounted` tengono uno dei due gruppi; `all` li elenca insieme. */
  show: 'all' | 'counted' | 'uncounted';
  limit: number; offset: number;
};

/** I singoli movimenti di un lato nei bucket mostrati in Andamento, dal più recente. Quelli non contati stanno dal lato del loro segno. */
export async function listFlowMovements(db: ReadDb, userId: string, search: FlowSearch): Promise<{ movements: FlowMovement[]; hasMore: boolean }> {
  const result = await db.query<FlowMovement>(
    `SELECT o.id, to_char(o.occurred_at AT TIME ZONE 'Europe/Rome', 'YYYY-MM-DD') AS day, o.kind, o.note, p.name AS "plannedExpense",
            a.amount::text AS "amountCents", m.bucket_name AS "bucketName", m.bucket_count AS "bucketCount",
            k.counts_as AS "countsAs", c.counts_as AS choice
     FROM operations o
     CROSS JOIN LATERAL (
       SELECT SUM(e.amount_cents) AS net, COALESCE(SUM(e.amount_cents) FILTER (WHERE b.in_trends), 0) AS shown,
              COUNT(*) FILTER (WHERE b.in_trends)::int AS bucket_count,
              CASE WHEN COUNT(*) FILTER (WHERE b.in_trends)=1 THEN MIN(b.name) FILTER (WHERE b.in_trends) END AS bucket_name
       FROM operation_entries e JOIN buckets b ON b.id=e.bucket_id WHERE e.operation_id=o.id
     ) m
     LEFT JOIN operation_flow_choices c ON c.operation_id=o.id
     LEFT JOIN planned_expense_payments pp ON pp.operation_id=o.id
     LEFT JOIN planned_expense_occurrences oc ON oc.id=pp.occurrence_id
     LEFT JOIN planned_expenses p ON p.id=oc.planned_expense_id
     CROSS JOIN LATERAL (SELECT ${countedAmountColumn} AS amount) a
     CROSS JOIN LATERAL (SELECT ${countsAsColumn} AS counts_as) k
     WHERE o.user_id=$1 AND a.amount<>0
       AND o.occurred_at >= to_date($3, 'YYYY-MM')::timestamp AT TIME ZONE 'Europe/Rome'
       AND o.occurred_at < (to_date($4, 'YYYY-MM') + interval '1 month')::timestamp AT TIME ZONE 'Europe/Rome'
       AND (($5<>'uncounted' AND k.counts_as=$2)
         OR ($5<>'counted' AND k.counts_as='none' AND (m.net>0)=($2='income')))
     ORDER BY o.occurred_at DESC, o.id DESC LIMIT $6::int OFFSET $7::int`,
    [userId, search.side, search.from, search.to, search.show, search.limit + 1, search.offset],
  );
  return { movements: result.rows.slice(0, search.limit), hasMore: result.rows.length > search.limit };
}
