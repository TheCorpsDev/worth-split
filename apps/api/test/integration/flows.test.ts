import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FlowMovement, MonthlyFlow } from '../../src/services/reads/flows.js';
import type { TrendMonth } from '../../src/services/reads/trends.js';
import { newAccount, richAccount, shiftMonth, thisMonth, type Account } from './richAccount.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const sum = (values: Array<string | bigint>) => values.reduce<bigint>((all, value) => all + BigInt(value), 0n);

describe.skipIf(!databaseUrl)('money in and out against a real PostgreSQL', () => {
  let app: FastifyInstance;
  let pool: pg.Pool;

  beforeAll(async () => {
    Object.assign(process.env, { DATABASE_URL: databaseUrl, SESSION_SECRET: 'i'.repeat(32), APP_ORIGIN: 'http://localhost:5173', NODE_ENV: 'test', OPERATION_LOG_ENABLED: 'false' });
    vi.stubGlobal('fetch', async () => { throw new Error('no network in tests'); });
    ({ pool } = await import('../../src/db/pool.js'));
    await (await import('../../src/db/migrate.js')).migrate();
    const { buildApp } = await import('../../src/app.js');
    const { loadConfig } = await import('../../src/config.js');
    app = await buildApp(loadConfig(), { logger: false });
  }, 60_000);
  afterAll(async () => { await app?.close(); await pool?.end(); });

  const flowsOf = async (account: Account) => (await account.send('GET', '/api/trends/flows')).json().months as MonthlyFlow[];
  const trendsOf = async (account: Account) => (await account.send('GET', '/api/trends')).json().months as TrendMonth[];
  const list = async (account: Account, side: 'income' | 'expense', query: Record<string, string> = {}) => {
    const params = new URLSearchParams({ side, from: shiftMonth(thisMonth(), -40), to: thisMonth(), limit: '100', ...query });
    const response = await account.send('GET', `/api/trends/movements?${params}`);
    expect(response.statusCode).toBe(200);
    return response.json() as { movements: FlowMovement[]; hasMore: boolean };
  };
  const count = (account: Account, id: string, countsAs: string | null) => account.send('PUT', `/api/operations/${id}/counts-as`, { countsAs });

  /** Ciò che deve valere in ogni mese, qualunque cosa si conti e comunque si conti. */
  async function expectToAddUp(account: Account) {
    const [flows, trends] = [await flowsOf(account), await trendsOf(account)];
    const totals = trends.map((month) => sum(month.buckets.map((bucket) => bucket.balanceCents)));
    const outside = trends.map((month) => sum(month.buckets.filter((bucket) => !bucket.includeInTotal).map((bucket) => bucket.balanceCents)));
    let excludedMoved = 0n;
    for (const [index, { month }] of trends.entries()) {
      const flow = flows.find((item) => item.month === month);
      const counted = flow ? BigInt(flow.incomeCents) - BigInt(flow.expenseCents) : 0n;
      const uncounted = flow ? BigInt(flow.uncountedIn.cents) + BigInt(flow.uncountedOut.cents) : 0n;
      expect(counted + uncounted, `change of ${month}`).toBe(totals[index]! - (totals[index - 1] ?? 0n));
      excludedMoved += BigInt(flow?.outsideTotalCents ?? '0');
      // I singoli movimenti di un mese danno i suoi totali, da entrambi i lati.
      for (const side of ['income', 'expense'] as const) {
        const { movements } = await list(account, side, { from: month, to: month });
        const mine = movements.filter((movement) => movement.countsAs === side);
        const spare = movements.filter((movement) => movement.countsAs === 'none');
        const uncountedSide = side === 'income' ? flow?.uncountedIn : flow?.uncountedOut;
        expect(sum(mine.map((movement) => movement.amountCents)) * (side === 'income' ? 1n : -1n), `${side} of ${month}`)
          .toBe(BigInt((side === 'income' ? flow?.incomeCents : flow?.expenseCents) ?? '0'));
        expect({ count: spare.length, cents: sum(spare.map((movement) => movement.amountCents)).toString() }).toEqual(uncountedSide ?? { count: 0, cents: '0' });
        expect(mine.length + spare.length).toBe(movements.length);
        expect(movements.every((movement) => movement.day.startsWith(month))).toBe(true);
      }
    }
    return { flows, trends, excludedMoved, excludedNow: outside.at(-1)! };
  }

  it('explains every change of the net worth, and nothing else counts', async () => {
    const account = await richAccount(app, pool);
    const before = await expectToAddUp(account);
    expect(before.trends.length).toBeGreaterThan(12);
    // Tutto ciò che sta nei bucket esclusi dal totale viene da movimenti contati.
    expect(before.excludedMoved).toBe(before.excludedNow);

    // Il bucket eliminato c'è nei mesi in cui aveva soldi, mai in quello attuale.
    const old = before.trends.map((month) => month.buckets.find((bucket) => bucket.name === 'Vecchio conto'));
    expect(old.filter((bucket) => bucket?.archived && bucket.balanceCents === '5000').length).toBeGreaterThan(3);
    expect(old.at(-1)).toBeUndefined();
    const dashboard = (await account.send('GET', '/api/dashboard')).json();
    expect(before.trends.at(-1)!.totalCents).toBe(dashboard.totalCents);

    const income = (await list(account, 'income')).movements;
    const expense = (await list(account, 'expense')).movements;
    // I trasferimenti non contano mai; uno stipendio è un solo movimento, in quanti bucket arrivi.
    expect([...income, ...expense].some((movement) => movement.kind === 'transfer')).toBe(false);
    expect(income.filter((movement) => movement.note === 'Stipendio').map((movement) => [movement.amountCents, movement.bucketCount, movement.bucketName, movement.choice]))
      .toEqual([['180001', 3, null, null], ['180001', 3, null, null], ['180001', 3, null, null]]);
    expect(income.find((movement) => movement.note === 'Regalo')).toMatchObject({ bucketName: 'Contanti nonna', bucketCount: 1, countsAs: 'income' });
    // Ciò che una spesa prevista restituisce abbassa le uscite, non è un'entrata.
    const phone = expense.filter((movement) => movement.plannedExpense === 'Telefono');
    expect(phone.map((movement) => movement.amountCents).sort()).toEqual(['-1299', '1299']);
    expect(expense.filter((movement) => movement.plannedExpense === 'Luce').map((movement) => movement.amountCents).sort()).toEqual(['-9500', '380']);
    expect(income.some((movement) => movement.plannedExpense !== null)).toBe(false);
    // L'accredito di un ribilanciamento è denaro come gli altri.
    expect([...income, ...expense].some((movement) => movement.kind === 'rebalance')).toBe(true);

    // Spostare soldi in un bucket escluso non cambia ciò che si è messo da parte, solo dove sta.
    const [current] = before.flows.slice(-1);
    const name = async (bucket: string) => (await pool.query('SELECT id FROM buckets WHERE user_id=$1 AND name=$2', [account.id, bucket])).rows[0].id;
    expect((await account.send('POST', '/api/transfers', { fromBucketId: await name('Spese'), toBucketId: await name('Contanti nonna'), amountCents: '700', idempotencyKey: randomUUID() })).statusCode).toBe(201);
    expect((await flowsOf(account)).at(-1)).toEqual({ ...current, outsideTotalCents: (BigInt(current!.outsideTotalCents) + 700n).toString() });

    // Le pagine non ripetono e non saltano nulla.
    const paged = [await list(account, 'expense', { limit: '3' }), await list(account, 'expense', { limit: '3', offset: '3' })];
    expect(paged[0]!.hasMore).toBe(true);
    expect(paged.flatMap((page) => page.movements)).toEqual(expense.slice(0, 6));
  });

  it('counts a movement as its owner says, without touching the ledger, and goes back', async () => {
    const account = await richAccount(app, pool);
    const ledger = async () => (await pool.query(
      'SELECT o.id,o.kind,o.note,o.occurred_at,e.amount_cents,e.balance_after_cents FROM operations o JOIN operation_entries e ON e.operation_id=o.id WHERE o.user_id=$1 ORDER BY o.id,e.id', [account.id])).rows;
    const [ledgerBefore, flowsBefore] = [await ledger(), await flowsOf(account)];
    const first = (await list(account, 'income')).movements.find((movement) => movement.note === 'Stipendio di partenza')!;
    const month = first.day.slice(0, 7);
    const flow = async () => (await flowsOf(account)).find((item) => item.month === month)!;

    expect((await count(account, first.id, 'none')).statusCode).toBe(204);
    expect(await flow()).toMatchObject({ incomeCents: '0', expenseCents: '0', uncountedIn: { count: 1, cents: '500000' }, uncountedOut: { count: 0, cents: '0' } });
    expect((await list(account, 'income', { show: 'uncounted' })).movements).toEqual([{ ...first, countsAs: 'none', choice: 'none' }]);
    expect((await list(account, 'income', { show: 'counted' })).movements.map((movement) => movement.id)).not.toContain(first.id);
    // Soldi entrati non finiscono tra le uscite solo perché non contano.
    expect((await list(account, 'expense', { show: 'uncounted' })).movements).toEqual([]);
    await expectToAddUp(account);

    expect((await count(account, first.id, 'expense')).statusCode).toBe(204);
    expect(await flow()).toMatchObject({ incomeCents: '0', expenseCents: '-500000', uncountedIn: { count: 0, cents: '0' } });
    await expectToAddUp(account);

    expect((await count(account, first.id, null)).statusCode).toBe(204);
    expect(await flowsOf(account)).toEqual(flowsBefore);
    expect(await ledger()).toEqual(ledgerBefore);

    // Un'uscita si può solo non contare: soldi andati via non sono un'entrata.
    const spent = (await list(account, 'expense')).movements.find((movement) => movement.note === 'Cena')!;
    const refused = await count(account, spent.id, 'income');
    expect([refused.statusCode, refused.json()]).toEqual([400, { error: 'INVALID_FLOW_CHOICE' }]);
    expect((await count(account, spent.id, 'none')).statusCode).toBe(204);
    expect((await list(account, 'expense', { show: 'uncounted' })).movements.map((movement) => movement.id)).toEqual([spent.id]);
    // Un trasferimento non ha nulla da contare.
    const transfer = ledgerBefore.find((row) => row.kind === 'transfer').id;
    expect((await count(account, transfer, 'none')).statusCode).toBe(400);
    expect((await count(account, spent.id, 'altro')).statusCode).toBe(400);
    await expectToAddUp(account);
  });

  it('keeps the movements of one account out of reach of another', async () => {
    const [owner, stranger] = [await richAccount(app, pool), await newAccount(app, pool)];
    const { id } = (await list(owner, 'income')).movements[0]!;
    const refused = await count(stranger, id, 'none');
    expect([refused.statusCode, refused.json()]).toEqual([404, { error: 'OPERATION_NOT_FOUND' }]);
    expect((await count(stranger, id, null)).statusCode).toBe(404);
    expect(await flowsOf(stranger)).toEqual([]);
    expect((await list(stranger, 'income')).movements).toEqual([]);
    expect((await pool.query('SELECT count(*)::int AS n FROM operation_flow_choices WHERE operation_id=$1', [id])).rows[0].n).toBe(0);
  });

  it('does not turn refunds into income when their planned expense is deleted for good', async () => {
    const account = await richAccount(app, pool);
    const flowsBefore = await flowsOf(account);
    // I rimborsi erano tra le uscite e lì devono restare.
    const [refund] = (await list(account, 'expense')).movements.filter((movement) => movement.plannedExpense === 'Telefono' && BigInt(movement.amountCents) > 0n);
    for (const plan of [account.plans.phone, account.plans.power]) {
      expect((await account.send('DELETE', `/api/planned-expenses/${plan}`)).statusCode).toBe(204);
      expect((await account.send('DELETE', `/api/planned-expenses/${plan}/permanent`)).statusCode).toBe(204);
    }
    expect(await flowsOf(account)).toEqual(flowsBefore);
    expect((await list(account, 'expense')).movements.find((movement) => movement.id === refund!.id)).toMatchObject({ plannedExpense: null, countsAs: 'expense', choice: 'expense' });
    await expectToAddUp(account);
  });

  it('records the answer about the first money together with the movement', async () => {
    const account = await newAccount(app, pool);
    const bucket = async (name: string) => {
      expect((await account.send('POST', '/api/buckets', { name, type: 'saving', icon: 'wallet', color: '#8B5CF6' })).statusCode).toBe(201);
      return (await pool.query<{ id: string }>('SELECT id FROM buckets WHERE user_id=$1 AND name=$2', [account.id, name])).rows[0]!.id;
    };
    const [one, two, three] = [await bucket('Uno'), await bucket('Due'), await bucket('Tre')];
    const seen = async () => Object.fromEntries((await account.send('GET', '/api/dashboard')).json().buckets.map((item: any) => [item.name, item.hasMovements]));
    expect(await seen()).toEqual({ Uno: false, Due: false, Tre: false });

    const post = (url: string, payload: object) => account.send('POST', url, { ...payload, idempotencyKey: randomUUID() });
    expect((await post('/api/distributions', { totalCents: '300', entries: [{ bucketId: one, amountCents: '100' }, { bucketId: two, amountCents: '200' }], countsAs: 'none' })).statusCode).toBe(201);
    expect((await post(`/api/buckets/${three}/adjust`, { mode: 'set', amountCents: '50', countsAs: 'none' })).statusCode).toBe(201);
    expect((await post(`/api/buckets/${three}/adjust`, { mode: 'set', amountCents: '0' })).statusCode).toBe(201);
    expect((await post('/api/rebalances', { bucketIds: [one], targetTotalCents: '1000', countsAs: 'income' })).statusCode).toBe(201);
    // Svuotato, ma non più nuovo.
    expect(await seen()).toEqual({ Uno: true, Due: true, Tre: true });
    expect(await flowsOf(account)).toEqual([{ month: thisMonth(), incomeCents: '900', expenseCents: '50', outsideTotalCents: '0', uncountedIn: { count: 2, cents: '350' }, uncountedOut: { count: 0, cents: '0' } }]);

    // Rifiutato per intero: non si scrive né il movimento né il saldo.
    const refused = await post(`/api/buckets/${one}/adjust`, { mode: 'subtract', amountCents: '10', countsAs: 'income' });
    expect([refused.statusCode, refused.json()]).toEqual([400, { error: 'INVALID_FLOW_CHOICE' }]);
    expect((await pool.query('SELECT balance_cents::text AS cents FROM buckets WHERE id=$1', [one])).rows[0].cents).toBe('1000');
    await expectToAddUp(account);
  });

  it('travels with the backup, and a backup from before it still imports', async () => {
    const [source, target] = [await richAccount(app, pool), await newAccount(app, pool)];
    const income = (await list(source, 'income')).movements;
    await count(source, income.at(-1)!.id, 'none');
    await count(source, income[0]!.id, 'expense');
    const flows = await flowsOf(source);
    const backup = (await source.send('GET', '/api/backup/export')).json();
    expect(backup.operations.filter((operation: any) => operation.countsAs !== null)).toHaveLength(2);
    expect((await target.send('POST', '/api/backup/import', backup)).statusCode).toBe(204);
    expect(await flowsOf(target)).toEqual(flows);
    await expectToAddUp(target);

    // Un file più vecchio non ha il campo: torna a decidere il segno.
    const older = { ...backup, operations: backup.operations.map((operation: any) => ({ ...operation, countsAs: undefined })) };
    expect((await target.send('POST', '/api/backup/import', older)).statusCode).toBe(204);
    expect((await flowsOf(target)).every((month) => month.uncountedIn.count === 0)).toBe(true);
    await expectToAddUp(target);

    const wrong = { ...backup, operations: backup.operations.map((operation: any) => (operation.kind === 'transfer' ? { ...operation, countsAs: 'none' } : operation)) };
    expect((await target.send('POST', '/api/backup/validate', wrong)).statusCode).toBe(400);

    // L'azzeramento porta via le scelte insieme ai movimenti.
    await target.send('POST', '/api/backup/import', backup);
    expect((await target.send('POST', '/api/backup/reset', { mode: 'partial', confirmation: 'RESET_PARTIAL' })).statusCode).toBe(204);
    expect((await pool.query('SELECT count(*)::int AS n FROM operation_flow_choices WHERE user_id=$1', [target.id])).rows[0].n).toBe(0);
  });
});
