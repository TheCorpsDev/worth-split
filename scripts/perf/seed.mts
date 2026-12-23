/**
 * Popola un database DI PROVA con molti dati, interamente in SQL.
 *
 * Non va MAI puntato a un database reale: svuota tutte le tabelle utente.
 * Uso:
 *   PERF_DATABASE_URL=postgres://perf:perf@127.0.0.1:55433/perf \
 *     npx tsx scripts/perf/seed.ts --ops=10000 --buckets=20 [--background-users=100] [--admin-users=5000]
 *
 * Crea:
 *  - un utente "pesante" (heavy) con --ops operazioni distribuite su 10 anni
 *    (metà negli ultimi 36 mesi, metà nei 7 anni precedenti), --buckets bucket,
 *    spese pianificate con occorrenze e pagamenti, template, verifiche istituto;
 *  - N utenti di sfondo con pochi dati, così la selettività per user_id è realistica;
 *  - tanti utenti "vuoti" per misurare GET /api/admin/users;
 *  - un amministratore.
 * Le password sono tutte uguali (PERF_PASSWORD) e l'hash viene calcolato una volta sola.
 */
import { createHash, randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import pg from 'pg';

const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const [key, value] = arg.replace(/^--/, '').split('=');
  return [key, value ?? 'true'];
}));
const url = process.env.PERF_DATABASE_URL;
if (!url || !/127\.0\.0\.1:55433|localhost:55433/.test(url)) {
  throw new Error('PERF_DATABASE_URL deve puntare al database di prova (porta 55433): il seed cancella tutti i dati.');
}
export const PERF_PASSWORD = 'perf-password-123456';
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

const heavyOps = Number(args.ops ?? 10_000);
const heavyBuckets = Number(args.buckets ?? 20);
const heavyPlanned = Number(args.planned ?? Math.max(10, Math.min(400, Math.round(heavyBuckets * 3))));
const backgroundUsers = Number(args['background-users'] ?? 100);
const adminUsers = Number(args['admin-users'] ?? 5000);
// --only-heavy: tiene utenti di sfondo e utenti vuoti già presenti e rigenera solo heavy/throwaway.
const onlyHeavy = args['only-heavy'] === 'true';

const pool = new pg.Pool({ connectionString: url, max: 2 });
const log = (message: string) => console.error(`[seed ${new Date().toISOString().slice(11, 19)}] ${message}`);

type Seeded = { id: string; email: string; token: string };

/** Crea un utente con impostazioni e una sessione già valida. */
async function createUser(client: pg.PoolClient, label: string, passwordHash: string, role: 'user' | 'admin' = 'user'): Promise<Seeded> {
  const email = `${label}@perf.example.it`;
  const id = (await client.query<{ id: string }>(
    `INSERT INTO users(email,password_hash,role,first_name,last_name) VALUES($1,$2,$3,'Perf',$4) RETURNING id`,
    [email, passwordHash, role, label],
  )).rows[0]!.id;
  await client.query('INSERT INTO user_settings(user_id) VALUES($1)', [id]);
  const token = randomUUID();
  await client.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '30 days')`, [id, sha256(token)]);
  return { id, email, token };
}

/**
 * Dati finanziari di un utente. Tutto è generato con generate_series:
 * le operazioni e le voci passano da tabelle temporanee, così il saldo dopo
 * ogni voce (balance_after_cents) si calcola con una window function e resta
 * coerente con i vincoli CHECK (>= 0) e con balance_cents dei bucket.
 */
async function seedFinancialData(client: pg.PoolClient, userId: string, options: { ops: number; buckets: number; planned: number; logos: boolean }) {
  const { ops, buckets, planned } = options;
  // Bucket: tipi a rotazione, ~70% con istituto, ~10% esclusi dal totale.
  await client.query(
    `INSERT INTO buckets(user_id,name,description,type,icon,color,sort_order,include_in_total,institution,product_type,account_reference,created_at)
     SELECT $1,'Bucket '||g,'Descrizione del bucket '||g,
            (ARRAY['spending','saving','investment','other'])[1+(g%4)]::bucket_type,
            'wallet','#'||lpad(to_hex((g*2654435)%16777215),6,'0'),g,(g%10)<>9,
            CASE WHEN g%10<7 THEN 'Banca '||(g%6) END,
            CASE WHEN g%10<7 THEN 'current_account' END,
            CASE WHEN g%10<7 THEN lpad((g*7919%10000)::text,4,'0') END,
            now()-interval '10 years'
     FROM generate_series(1,$2::int) g`,
    [userId, buckets],
  );
  if (options.logos) {
    // Logo da ~30 KB per bucket: pesa nel TOAST, non deve rallentare le query che non lo leggono.
    await client.query(
      `UPDATE buckets SET logo=decode('89504e470d0a1a0a'||repeat('0123456789abcdef',3750),'hex'),logo_mime='image/png',logo_updated_at=now() WHERE user_id=$1`,
      [userId],
    );
  }
  await client.query(`CREATE TEMP TABLE b_idx ON COMMIT DROP AS
    SELECT id,(row_number() OVER (ORDER BY sort_order))::int-1 AS idx FROM buckets WHERE user_id=$1`, [userId]);

  // Spese pianificate: mix di frequenze, modalità e regole.
  await client.query(
    `INSERT INTO planned_expenses(user_id,bucket_id,name,description,category,amount_cents,amount_mode,frequency,due_rule,due_day,due_date,start_month,duration_months,archived_at)
     SELECT $1,(SELECT id FROM b_idx WHERE idx=(g*7)%$3),'Spesa '||g,'Spesa pianificata '||g,
            (ARRAY['subscription','installment','one_time','other'])[1+(g%4)],
            (500+(g*7919)%90000)::bigint,
            CASE WHEN g%3=0 THEN 'estimated' ELSE 'fixed' END,
            f.frequency,
            f.rule,
            CASE WHEN f.rule='exact' AND f.frequency<>'once' THEN 1+(g%28) END,
            CASE WHEN f.rule='exact' AND f.frequency='once' THEN (sm.start_month+((g%25)||' days')::interval)::date END,
            sm.start_month,
            CASE WHEN f.frequency='monthly' AND g%4=0 THEN 6+(g%30) END,
            CASE WHEN g%15=0 THEN now()-interval '40 days' END
     FROM generate_series(1,$2::int) g
     CROSS JOIN LATERAL (SELECT (ARRAY['monthly','monthly','monthly','bimonthly','quarterly','semiannual','annual','once'])[1+(g%8)] AS frequency,
                                (ARRAY['month','exact','start','mid','end'])[1+(g%5)] AS rule) f
     CROSS JOIN LATERAL (SELECT date_trunc('month',now()-((g%36)||' months')::interval)::date AS start_month) sm`,
    [userId, planned, buckets],
  );
  // Occorrenze materializzate: ogni mese attivo degli ultimi 36 (chiuse nel passato, aperta quella corrente).
  await client.query(
    `INSERT INTO planned_expense_occurrences(planned_expense_id,user_id,period,amount_cents,due_date,status,completed_at)
     SELECT p.id,p.user_id,m.period,
            p.amount_cents+CASE WHEN p.amount_mode='estimated' THEN 100 ELSE 0 END,
            (m.period+interval '14 days')::date,
            CASE WHEN m.period<date_trunc('month',now())::date THEN 'completed' ELSE 'open' END,
            CASE WHEN m.period<date_trunc('month',now())::date THEN (m.period+interval '15 days') END
     FROM planned_expenses p
     CROSS JOIN LATERAL (SELECT date_trunc('month',now())::date-(k||' months')::interval AS pm FROM generate_series(0,35) k) x
     CROSS JOIN LATERAL (SELECT x.pm::date AS period) m
     WHERE p.user_id=$1 AND p.archived_at IS NULL AND m.period>=p.start_month
       AND (p.frequency='once' AND m.period=p.start_month
         OR p.frequency='monthly' AND (p.duration_months IS NULL OR m.period<(p.start_month+(p.duration_months||' months')::interval)::date)
         OR p.frequency IN ('bimonthly','quarterly','semiannual','annual') AND
            ((EXTRACT(YEAR FROM m.period)*12+EXTRACT(MONTH FROM m.period))-(EXTRACT(YEAR FROM p.start_month)*12+EXTRACT(MONTH FROM p.start_month)))
            %CASE p.frequency WHEN 'bimonthly' THEN 2 WHEN 'quarterly' THEN 3 WHEN 'semiannual' THEN 6 ELSE 12 END=0)`,
    [userId],
  );
  // Visibilità del totale stimato per una parte delle spese stimate.
  await client.query(
    `INSERT INTO planned_expense_estimated_total_visibility(planned_expense_id,user_id,effective_month,included_in_estimated_total)
     SELECT id,user_id,date_trunc('month',now()-interval '3 months')::date,false
     FROM planned_expenses WHERE user_id=$1 AND amount_mode='estimated' AND archived_at IS NULL`,
    [userId],
  );

  // Operazioni "generiche" + operazioni dei pagamenti pianificati (stesse tabelle temporanee).
  await client.query(`CREATE TEMP TABLE t_ops ON COMMIT DROP AS
    SELECT gen_random_uuid() AS id,g AS n,
           (ARRAY['adjustment','adjustment','adjustment','adjustment','adjustment','transfer','transfer','transfer','distribution','rebalance'])[1+floor(random()*10)::int]::operation_kind AS kind,
           CASE WHEN random()<0.5 THEN now()-random()*interval '1095 days'
                ELSE now()-interval '1095 days'-random()*interval '2555 days' END AS occurred_at,
           NULL::uuid AS payment_occurrence_id
    FROM generate_series(1,$1::int) g`, [ops]);
  await client.query(
    `INSERT INTO t_ops(id,n,kind,occurred_at,payment_occurrence_id)
     SELECT gen_random_uuid(),$2::int+row_number() OVER (),'adjustment',o.completed_at,o.id
     FROM planned_expense_occurrences o WHERE o.user_id=$1 AND o.status='completed'`,
    [userId, ops],
  );
  await client.query(`CREATE TEMP TABLE t_entries ON COMMIT DROP AS
    -- adjustment/rebalance: una voce
    SELECT gen_random_uuid() AS id,o.id AS operation_id,o.occurred_at,
           floor(random()*$1::int)::int AS bucket_idx,
           ((CASE WHEN random()<0.55 THEN 1 ELSE -1 END)*(500+floor(random()*50000)))::bigint AS amount_cents
    FROM t_ops o WHERE o.kind IN ('adjustment','rebalance') AND o.payment_occurrence_id IS NULL
    UNION ALL
    -- transfer: due voci opposte su bucket diversi
    SELECT gen_random_uuid(),o.id,o.occurred_at,
           CASE s.side WHEN 1 THEN o.a ELSE (o.a+1+o.shift)%$1::int END,
           CASE s.side WHEN 1 THEN -o.amount ELSE o.amount END
    FROM (SELECT id,occurred_at,floor(random()*$1::int)::int AS a,floor(random()*GREATEST($1::int-1,1))::int AS shift,
                 (500+floor(random()*50000))::bigint AS amount FROM t_ops WHERE kind='transfer') o
    CROSS JOIN (VALUES (1),(2)) s(side) WHERE $1::int>1
    UNION ALL
    -- distribution: da 3 a 8 voci positive su bucket consecutivi
    SELECT gen_random_uuid(),o.id,o.occurred_at,(o.start+k)%$1::int,(1000+floor(random()*80000))::bigint
    FROM (SELECT id,occurred_at,floor(random()*$1::int)::int AS start,3+floor(random()*6)::int AS cnt FROM t_ops WHERE kind='distribution') o
    CROSS JOIN LATERAL generate_series(0,LEAST(o.cnt,$1::int)-1) k
    UNION ALL
    -- pagamenti pianificati: voce negativa sul bucket della spesa
    SELECT gen_random_uuid(),o.id,o.occurred_at,bi.idx,-po.amount_cents
    FROM t_ops o JOIN planned_expense_occurrences po ON po.id=o.payment_occurrence_id
    JOIN planned_expenses pe ON pe.id=po.planned_expense_id JOIN b_idx bi ON bi.id=pe.bucket_id`, [buckets]);
  await client.query('CREATE INDEX ON t_entries(bucket_idx, occurred_at, operation_id)');

  // Saldo progressivo per bucket e deposito iniziale che lo mantiene sempre >= 0.
  await client.query(`CREATE TEMP TABLE t_run ON COMMIT DROP AS
    SELECT e.id,e.operation_id,e.bucket_idx,e.occurred_at,e.amount_cents,
           SUM(e.amount_cents) OVER (PARTITION BY e.bucket_idx ORDER BY e.occurred_at,e.operation_id,e.id) AS run
    FROM t_entries e`);
  await client.query(`CREATE TEMP TABLE t_open ON COMMIT DROP AS
    SELECT bucket_idx,GREATEST(0,-MIN(run))+10000 AS opening,MIN(occurred_at)-interval '1 day' AS at,gen_random_uuid() AS op_id
    FROM t_run GROUP BY bucket_idx`);
  await client.query(`INSERT INTO operations(id,user_id,kind,note,occurred_at,created_at)
    SELECT id,$1,kind,CASE WHEN payment_occurrence_id IS NULL THEN 'Operazione '||n ELSE 'Spesa pianificata' END,occurred_at,occurred_at FROM t_ops`, [userId]);
  await client.query(`INSERT INTO operations(id,user_id,kind,note,occurred_at,created_at)
    SELECT op_id,$1,'adjustment','Saldo iniziale',at,at FROM t_open`, [userId]);
  await client.query(`INSERT INTO operation_entries(id,operation_id,bucket_id,amount_cents,balance_after_cents)
    SELECT r.id,r.operation_id,bi.id,r.amount_cents,r.run+op.opening
    FROM t_run r JOIN t_open op USING (bucket_idx) JOIN b_idx bi ON bi.idx=r.bucket_idx`);
  await client.query(`INSERT INTO operation_entries(operation_id,bucket_id,amount_cents,balance_after_cents)
    SELECT op.op_id,bi.id,op.opening,op.opening FROM t_open op JOIN b_idx bi ON bi.idx=op.bucket_idx`);
  await client.query(`UPDATE buckets b SET balance_cents=s.bal
    FROM (SELECT bucket_id,SUM(amount_cents) AS bal FROM operation_entries WHERE bucket_id IN (SELECT id FROM b_idx) GROUP BY bucket_id) s
    WHERE b.id=s.bucket_id`);
  // Pagamenti delle spese pianificate: collegati alle loro operazioni.
  await client.query(`INSERT INTO planned_expense_payments(occurrence_id,user_id,operation_id,amount_cents,note,idempotency_key,created_at)
    SELECT o.payment_occurrence_id,$1,o.id,po.amount_cents,'Pagamento',gen_random_uuid(),o.occurred_at
    FROM t_ops o JOIN planned_expense_occurrences po ON po.id=o.payment_occurrence_id`, [userId]);

  // Template (fissi e percentuali) e verifiche istituto.
  const templates = Math.min(12, Math.max(3, Math.round(buckets / 2)));
  await client.query(`INSERT INTO templates(user_id,name,allocation_mode)
    SELECT $1,'Template '||g,CASE WHEN g%3=0 THEN 'percentage' ELSE 'fixed' END FROM generate_series(1,$2::int) g`, [userId, templates]);
  await client.query(`INSERT INTO template_items(template_id,bucket_id,amount_cents,percentage_basis_points,sort_order)
    SELECT t.id,bi.id,CASE WHEN t.allocation_mode='fixed' THEN 1000+bi.idx*100 END,
           CASE WHEN t.allocation_mode='percentage' THEN (10000/LEAST($2::int,5))+CASE WHEN bi.idx=0 THEN 10000-(10000/LEAST($2::int,5))*LEAST($2::int,5) ELSE 0 END END,
           bi.idx
    FROM templates t JOIN b_idx bi ON bi.idx<LEAST($2::int,5) WHERE t.user_id=$1`, [userId, buckets]);
  await client.query(`INSERT INTO institution_checks(user_id,institution,actual_balance_cents)
    SELECT $1,institution,SUM(balance_cents)+100 FROM buckets WHERE user_id=$1 AND institution IS NOT NULL GROUP BY institution`, [userId]);
  await client.query(`INSERT INTO backup_exports(user_id,created_at,protected,size_bytes,bucket_count,operation_count,planned_expense_count,template_count)
    SELECT $1,now()-(g||' days')::interval,false,1000,$2::int,$3::int,$4::int,$5::int FROM generate_series(1,10) g`, [userId, buckets, ops, planned, templates]);
}

async function main() {
  const passwordHash = await argon2.hash(PERF_PASSWORD, { type: argon2.argon2id });
  const client = await pool.connect();
  const sessions: Record<string, unknown> = {};
  try {
    let admin: Seeded;
    if (onlyHeavy) {
      log('rigenero solo heavy e throwaway');
      // Stesso ordine dell'azzeramento dati dell'app: le voci dei template puntano ai bucket senza cascade.
      const ids = `(SELECT id FROM users WHERE email IN ('heavy@perf.example.it','throwaway@perf.example.it'))`;
      for (const table of ['templates', 'planned_expense_payments', 'planned_expense_occurrences', 'planned_expenses', 'institution_checks', 'operations', 'buckets']) {
        await client.query(`DELETE FROM ${table} WHERE user_id IN ${ids}`);
      }
      await client.query(`DELETE FROM users WHERE id IN ${ids}`);
      await client.query(`DELETE FROM sessions WHERE user_id=(SELECT id FROM users WHERE email='admin@perf.example.it')`);
      const row = (await client.query<{ id: string }>(`SELECT id FROM users WHERE email='admin@perf.example.it'`)).rows[0]!;
      const token = randomUUID();
      await client.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '30 days')`, [row.id, sha256(token)]);
      admin = { id: row.id, email: 'admin@perf.example.it', token };
    } else {
      log('svuoto le tabelle utente');
      await client.query('TRUNCATE users CASCADE');
      await client.query('TRUNCATE operation_log_outbox');
      await client.query('BEGIN');
      admin = await createUser(client, 'admin', passwordHash, 'admin');
      await client.query('COMMIT');
    }
    await client.query('SELECT pg_stat_statements_reset()');

    await client.query('BEGIN');
    const heavy = await createUser(client, 'heavy', passwordHash);
    log(`utente pesante: ${heavyOps} operazioni, ${heavyBuckets} bucket, ${heavyPlanned} spese pianificate`);
    await seedFinancialData(client, heavy.id, { ops: heavyOps, buckets: heavyBuckets, planned: heavyPlanned, logos: true });
    await client.query('COMMIT');

    // Un utente "throwaway" con dati medi per le rotte distruttive (reset/import/eliminazione).
    await client.query('BEGIN');
    const throwaway = await createUser(client, 'throwaway', passwordHash);
    await seedFinancialData(client, throwaway.id, { ops: Math.min(heavyOps, 3000), buckets: Math.min(heavyBuckets, 20), planned: 20, logos: false });
    await client.query('COMMIT');

    const background: Seeded[] = [];
    if (!onlyHeavy) {
      log(`${backgroundUsers} utenti di sfondo (10 bucket, 1000 operazioni ciascuno)`);
      for (let i = 0; i < backgroundUsers; i++) {
        await client.query('BEGIN');
        const user = await createUser(client, `bg${i}`, passwordHash);
        await seedFinancialData(client, user.id, { ops: 1000, buckets: 10, planned: 10, logos: false });
        await client.query('COMMIT');
        background.push(user);
      }
      log(`${adminUsers} utenti vuoti (per GET /api/admin/users)`);
      await client.query(
        `WITH inserted AS (
           INSERT INTO users(email,password_hash,role,first_name,last_name)
           SELECT 'bulk'||g||'@perf.example.it',$1,'user','Bulk',g::text FROM generate_series(1,$2::int) g RETURNING id)
         INSERT INTO user_settings(user_id) SELECT id FROM inserted`,
        [passwordHash, adminUsers],
      );
    }
    Object.assign(sessions, { admin, heavy, throwaway, background: background.slice(0, 5) });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }

  log('VACUUM (ANALYZE) per avere statistiche e visibility map realistiche');
  const maintenance = await pool.connect();
  try {
    await maintenance.query('VACUUM (ANALYZE)');
  } finally {
    maintenance.release();
  }

  // Controlli di coerenza sui dati generati.
  const check = await pool.query(`
    SELECT (SELECT COUNT(*) FROM buckets WHERE balance_cents<>COALESCE((SELECT SUM(amount_cents) FROM operation_entries e WHERE e.bucket_id=buckets.id),0)) AS bad_balances,
           (SELECT COUNT(*) FROM operation_entries WHERE balance_after_cents<0) AS negative_after,
           (SELECT COUNT(*) FROM operations) AS operations,
           (SELECT COUNT(*) FROM operation_entries) AS entries,
           (SELECT COUNT(*) FROM buckets) AS buckets,
           (SELECT COUNT(*) FROM planned_expenses) AS planned,
           (SELECT COUNT(*) FROM planned_expense_occurrences) AS occurrences,
           (SELECT COUNT(*) FROM planned_expense_payments) AS payments,
           (SELECT COUNT(*) FROM users) AS users,
           pg_size_pretty(pg_database_size(current_database())) AS db_size`);
  const heavyRow = await pool.query(
    `SELECT (SELECT COUNT(*) FROM operations WHERE user_id=$1) AS operations,
            (SELECT COUNT(*) FROM operation_entries e JOIN operations o ON o.id=e.operation_id WHERE o.user_id=$1) AS entries,
            (SELECT COUNT(*) FROM planned_expense_payments WHERE user_id=$1) AS payments`,
    [(sessions.heavy as Seeded).id],
  );
  log(`controlli: ${JSON.stringify(check.rows[0])}`);
  log(`utente pesante: ${JSON.stringify(heavyRow.rows[0])}`);
  if (Number(check.rows[0].bad_balances) !== 0 || Number(check.rows[0].negative_after) !== 0) throw new Error('Dati incoerenti: saldi o balance_after errati');
  // Le sessioni vengono scritte su stdout, per il benchmark.
  console.log(JSON.stringify({ sessions, stats: { ...check.rows[0], heavy: heavyRow.rows[0] } }));
}

main().then(() => pool.end()).catch((error) => { console.error(error); process.exitCode = 1; });
