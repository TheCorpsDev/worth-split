import { createHash, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
export function shiftMonth(month: string, offset: number): string {
  const [year, value] = month.split('-').map(Number) as [number, number];
  const date = new Date(Date.UTC(year, value - 1 + offset, 1));
  return date.toISOString().slice(0, 7);
}
export const thisMonth = () => today().slice(0, 7);

export type Account = { id: string; cookies: { worth_session: string }; send: (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object) => Promise<{ statusCode: number; json: () => any }> };
let address = 0;

export async function newAccount(app: FastifyInstance, pool: pg.Pool): Promise<Account> {
  const id = (await pool.query<{ id: string }>('INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id', [`rich-${randomUUID()}@example.it`, 'unused'])).rows[0]!.id;
  await pool.query('INSERT INTO user_settings(user_id) VALUES($1)', [id]);
  const token = randomUUID();
  await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '30 days')`, [id, sha256(token)]);
  const cookies = { worth_session: token };
  const send: Account['send'] = async (method, url, payload) =>
    app.inject({ method, url, cookies, remoteAddress: `10.20.${++address >> 8}.${address & 255}`, ...(payload && { payload }) });
  return { id, cookies, send };
}

/**
 * An account that uses every feature the reads have to describe: buckets in and out of the total,
 * protected, archived, a goal, securities, a value typed by hand, and planned expenses that are paid,
 * part paid, corrected, cancelled, left out of the estimate and finished but not archived yet.
 */
export async function richAccount(app: FastifyInstance, pool: pg.Pool) {
  const account = await newAccount(app, pool);
  const month = thisMonth();
  const ok = async (method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object) => {
    const response = await account.send(method, url, payload);
    if (response.statusCode >= 300) throw new Error(`${method} ${url}: ${response.statusCode} ${JSON.stringify(response.json())}`);
    return response.statusCode === 204 ? undefined : response.json();
  };
  const bucket = async (input: object) => (await ok('POST', '/api/buckets', { icon: 'wallet', color: '#8B5CF6', ...input }));
  const key = () => randomUUID();
  const idOf = async (name: string) => (await pool.query<{ id: string }>('SELECT id FROM buckets WHERE user_id=$1 AND name=$2', [account.id, name])).rows[0]!.id;
  /** Movements are always written now: the history is moved back afterwards. */
  const move = async (url: string, payload: object, monthsAgo = 0, day = 10) => {
    const { operationId } = await ok('POST', url, { ...payload, idempotencyKey: key() });
    if (monthsAgo) await pool.query(`UPDATE operations SET occurred_at=($2::date + time '12:00') AT TIME ZONE 'Europe/Rome' WHERE id=$1`, [operationId, `${shiftMonth(month, -monthsAgo)}-${String(day).padStart(2, '0')}`]);
    return operationId as string;
  };

  await bucket({ name: 'Spese', type: 'spending', institution: 'Banca Alfa', productType: 'current_account', accountReference: 'REF-SEGRETO-4321', updateReminder: { everyMonths: 1, startOn: '2026-01-31' } });
  await bucket({ name: 'Emergenza', type: 'saving', institution: 'Banca Alfa', withdrawalProtected: true });
  await bucket({ name: 'Giappone', type: 'goal', institution: 'Banca Beta', goalTargetCents: '300000', goalDate: `${shiftMonth(month, 9)}-28` });
  await bucket({ name: 'ETF', type: 'investment', institution: 'Broker', productType: 'investment_account' });
  await bucket({ name: 'Fondo pensione', type: 'pension' });
  await bucket({ name: 'Contanti nonna', type: 'cash' });
  await bucket({ name: 'Vecchio conto', type: 'other' });
  const ids = Object.fromEntries(await Promise.all(['Spese', 'Emergenza', 'Giappone', 'ETF', 'Fondo pensione', 'Contanti nonna', 'Vecchio conto'].map(async (name) => [name, await idOf(name)]))) as Record<string, string>;
  await pool.query(`UPDATE buckets SET created_at=now()-interval '16 months' WHERE user_id=$1`, [account.id]);
  await ok('PATCH', `/api/buckets/${ids['Contanti nonna']}/total-visibility`, { includeInTotal: false });

  await move('/api/distributions', { totalCents: '500000', entries: [{ bucketId: ids.Spese, amountCents: '150000' }, { bucketId: ids.Emergenza, amountCents: '200000' }, { bucketId: ids.Giappone, amountCents: '50000' }, { bucketId: ids.ETF, amountCents: '100000' }], note: 'Stipendio di partenza' }, 14);
  await move(`/api/buckets/${ids['Fondo pensione']}/adjust`, { mode: 'add', amountCents: '80000' }, 13);
  await move(`/api/buckets/${ids['Contanti nonna']}/adjust`, { mode: 'add', amountCents: '12345', note: 'Regalo' }, 12);
  await move(`/api/buckets/${ids['Vecchio conto']}/adjust`, { mode: 'add', amountCents: '5000' }, 11);
  await move('/api/transfers', { fromBucketId: ids['Vecchio conto'], toBucketId: ids.Spese, amountCents: '5000', note: 'Chiusura vecchio conto' }, 6, 1);
  for (const monthsAgo of [3, 2, 1]) await move('/api/distributions', { totalCents: '180001', entries: [{ bucketId: ids.Spese, amountCents: '120001' }, { bucketId: ids.Giappone, amountCents: '20000' }, { bucketId: ids.ETF, amountCents: '40000' }], note: 'Stipendio' }, monthsAgo, 27);
  await move('/api/transfers', { fromBucketId: ids.Emergenza, toBucketId: ids.Spese, amountCents: '30000', note: 'Caldaia rotta 100%' });
  await move(`/api/buckets/${ids.Spese}/adjust`, { mode: 'subtract', amountCents: '4550', note: 'Cena' });
  await move(`/api/buckets/${ids.Giappone}/adjust`, { mode: 'set', amountCents: '110050', note: 'Allineato' });
  await move('/api/rebalances', { bucketIds: [ids.Spese, ids.Giappone], targetTotalCents: '500000' });
  await ok('DELETE', `/api/buckets/${ids['Vecchio conto']}`);

  await pool.query(`INSERT INTO instrument_prices(isin,symbol,name,price_eur,priced_at) VALUES('IE00B4L5Y983','EUNL','MSCI World',100.5,'2026-12-28T16:30:00Z'),('US0378331005','AAPL','Apple',210.25,'2026-12-28T16:30:00Z') ON CONFLICT DO NOTHING`);
  await pool.query(`INSERT INTO bucket_holdings(bucket_id,user_id,isin,name,quantity,cost_cents) VALUES($1,$2,'IE00B4L5Y983','MSCI World',15.12345678,140000),($1,$2,'US0378331005','Apple',1.5,30000)`, [ids.ETF, account.id]);
  await pool.query(`INSERT INTO holding_movements(bucket_id,user_id,kind,isin,name,quantity,amount_cents,price_eur) VALUES($1,$2,'added','IE00B4L5Y983','MSCI World',15.12345678,140000,92.5),($1,$2,'added','US0378331005','Apple',1.5,30000,200)`, [ids.ETF, account.id]);
  await pool.query(`UPDATE buckets SET value_tracking='automatic' WHERE id=$1`, [ids.ETF]);
  await pool.query(`INSERT INTO bucket_valuations(bucket_id,user_id,valued_on,value_cents,balance_cents) SELECT id,user_id,'2026-12-28',ROUND(15.12345678*100.5*100+1.5*210.25*100)+50000,balance_cents FROM buckets WHERE id=$1`, [ids.ETF]);
  await ok('PUT', `/api/buckets/${ids['Fondo pensione']}/valuation`, { valueCents: '78500' });
  await move(`/api/buckets/${ids['Fondo pensione']}/adjust`, { mode: 'add', amountCents: '2500' });

  const plan = async (input: object) => (await ok('POST', '/api/planned-expenses', { bucketId: ids.Spese, category: 'other', amountMode: 'fixed', frequency: 'monthly', startMonth: shiftMonth(month, -4), ...input })).id as string;
  const pay = (id: string, amountCents: string, complete: boolean, at = month) => ok('POST', `/api/planned-expenses/${id}/payments`, { month: at, amountCents, complete, idempotencyKey: key() });
  const plans = {
    rent: await plan({ name: 'Affitto', amountCents: '65000', dueRule: 'start' }),
    food: await plan({ name: 'Spesa alimentare', amountCents: '40000', amountMode: 'estimated' }),
    phone: await plan({ name: 'Telefono', category: 'subscription', amountCents: '1299', dueRule: 'exact', dueDay: 31 }),
    loan: await plan({ name: 'Rata divano', category: 'installment', amountCents: '8333', durationMonths: 6, dueRule: 'mid' }),
    insurance: await plan({ name: 'Assicurazione', category: 'one_time', amountCents: '42000', frequency: 'annual', startMonth: shiftMonth(month, 2), dueRule: 'end' }),
    power: await plan({ name: 'Luce', amountCents: '9000', amountMode: 'estimated', frequency: 'bimonthly', startMonth: shiftMonth(month, -2) }),
    hidden: await plan({ name: 'Palestra', category: 'subscription', amountCents: '3500' }),
    outside: await plan({ name: 'Fiori nonna', amountCents: '1500', bucketId: ids['Contanti nonna'] }),
    future: await plan({ name: 'Volo Tokyo', category: 'one_time', amountCents: '80000', frequency: 'once', startMonth: shiftMonth(month, 3), bucketId: ids.Giappone }),
    big: await plan({ name: 'Lavori', amountCents: '900000', frequency: 'once', startMonth: shiftMonth(month, 1), bucketId: ids.Emergenza }),
    ended: await plan({ name: 'Vecchia rata', category: 'installment', amountCents: '2000', startMonth: shiftMonth(month, -5), durationMonths: 3 }),
    archived: await plan({ name: 'Rivista', category: 'subscription', amountCents: '700' }),
  };
  await pay(plans.rent, '65000', true);
  await pay(plans.food, '12050', false);
  await pay(plans.power, '9500', true);
  await ok('POST', `/api/planned-expenses/${plans.power}/correct`, { month, actualTotalCents: '9120', idempotencyKey: key() });
  await pay(plans.phone, '1299', true);
  await ok('POST', `/api/planned-expenses/${plans.phone}/cancel-payments`, { month, idempotencyKey: key() });
  await ok('POST', `/api/planned-expenses/${plans.hidden}/estimated-total-visibility`, { month, includedInEstimatedTotal: false, scope: 'from_month' });
  await ok('DELETE', `/api/planned-expenses/${plans.archived}`);

  await ok('POST', '/api/templates', { name: 'Stipendio', mode: 'percentage', items: [{ bucketId: ids.Spese, percentageBasisPoints: 3333 }, { bucketId: ids.Giappone, percentageBasisPoints: 3333, receivesRemainder: true }, { bucketId: ids.ETF, percentageBasisPoints: 3334 }] });
  await ok('POST', '/api/templates', { name: 'Tredicesima', mode: 'fixed', items: [{ bucketId: ids.Emergenza, amountCents: '50000' }, { bucketId: ids.Giappone, amountCents: '25000' }] });
  await ok('PUT', '/api/institutions/check', { institution: 'Banca Alfa', actualBalanceCents: '100' });
  const beta = (await pool.query<{ cents: string }>('SELECT balance_cents::text AS cents FROM buckets WHERE id=$1', [ids.Giappone])).rows[0]!.cents;
  await ok('PUT', '/api/institutions/check', { institution: 'Banca Beta', actualBalanceCents: beta });
  await pool.query(`UPDATE buckets SET balance_confirmed_at=now()-interval '3 months' WHERE id=$1`, [ids.Spese]);
  return { ...account, buckets: ids, plans };
}
