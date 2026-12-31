import type { PoolClient } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { canCountAs } from '../src/domain/flows.js';
import { recordOperation } from '../src/services/ledger.js';

const bucketId = '00000000-0000-4000-8000-000000000001';

describe('how a movement can be counted', () => {
  it('follows the direction of the money', () => {
    expect((['income', 'expense', 'none'] as const).map((choice) => canCountAs(500n, choice))).toEqual([true, true, true]);
    expect((['income', 'expense', 'none'] as const).map((choice) => canCountAs(-500n, choice))).toEqual([false, true, true]);
    expect((['income', 'expense', 'none'] as const).map((choice) => canCountAs(0n, choice))).toEqual([false, false, false]);
  });

  it('is written next to the movement only when it was chosen, and refused before touching a balance', async () => {
    const query = vi.fn(async (sql: string) => ({ rows: [{ id: sql.startsWith('INSERT') ? 'operation-1' : bucketId, balance_cents: '1000' }], rowCount: 1 }));
    const client = { query } as unknown as PoolClient;
    const choices = () => query.mock.calls.filter(([sql]) => sql.includes('operation_flow_choices'));

    await recordOperation(client, 'user-1', 'adjustment', [{ bucketId, amountCents: '500' }]);
    expect(choices()).toHaveLength(0);
    await recordOperation(client, 'user-1', 'adjustment', [{ bucketId, amountCents: '500' }], undefined, undefined, 'none');
    expect(choices()).toEqual([[expect.any(String), ['operation-1', 'user-1', 'none']]]);

    query.mockClear();
    await expect(recordOperation(client, 'user-1', 'adjustment', [{ bucketId, amountCents: '-500' }], undefined, undefined, 'income')).rejects.toThrow('INVALID_FLOW_CHOICE');
    expect(query).not.toHaveBeenCalled();
  });
});
