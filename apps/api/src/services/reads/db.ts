import type { Pool, PoolClient } from 'pg';

/**
 * Where a read runs: the shared pool for the app's routes, or one client when
 * several reads must see the same instant. A client runs one query at a time,
 * so these functions never start two together: callers on the pool do that.
 */
export type ReadDb = Pick<Pool | PoolClient, 'query'>;
