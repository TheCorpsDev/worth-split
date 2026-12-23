import { EventEmitter } from 'node:events';
import pg from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { surviveConnectionLoss } from '../src/db/connectionLoss.js';

// Il pool è quello vero: finta è solo la connessione, che si può far cadere a comando.
class FakeClient extends EventEmitter {
  _queryable = true;
  connect(done: (error?: Error) => void) { done(); }
  end(done?: () => void) { done?.(); }
  drop() {
    this._queryable = false;
    this.emit('error', Object.assign(new Error('terminating connection'), { code: '57P01' }));
  }
}

function openPool() {
  const pool = new pg.Pool({ Client: FakeClient as unknown as new () => pg.Client });
  const warn = vi.fn();
  surviveConnectionLoss(pool, { warn });
  const connect = async () => await pool.connect() as unknown as FakeClient & { release(): void };
  return { pool, warn, connect };
}

describe('connections closed by the database', () => {
  it('survives the loss of an idle connection and opens a new one', async () => {
    const { pool, warn, connect } = openPool();
    const lost = await connect();
    lost.release();
    expect(() => lost.drop()).not.toThrow();
    expect(warn).toHaveBeenCalledExactlyOnceWith({ errorCode: '57P01' }, 'Database connection lost');
    expect(pool.totalCount).toBe(0);
    expect(await connect()).not.toBe(lost);
  });

  it('survives the loss of a connection in use and never lends it again', async () => {
    const { pool, warn, connect } = openPool();
    const lost = await connect();
    expect(() => lost.drop()).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(1);
    lost.release();
    expect(pool.totalCount).toBe(0);
    expect(await connect()).not.toBe(lost);
  });
});
