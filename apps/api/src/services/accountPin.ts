import argon2 from 'argon2';
import { pool } from '../db/pool.js';

export const MAX_PIN_FAILURES = 5;
/** Pause after each wrong PIN; the last one also covers a check cut short by a crash. */
const PIN_WAITS_MS = [2_000, 5_000, 15_000, 30_000, 30_000];

export type PinResult =
  | { result: 'ok' }
  | { result: 'wrong'; left: number; waitMs: number }
  | { result: 'wait'; waitMs: number }
  /** The session has been closed: only the password opens the app again. */
  | { result: 'exhausted' }
  /** The account has no PIN. */
  | { result: 'none' };

// Six digits are few: without the server secret, a copy of the database alone
// would be enough to try them all.
const options = (secret: string) => ({ type: argon2.argon2id, secret: Buffer.from(secret) });
export const hashPin = (pin: string, secret: string) => argon2.hash(pin, options(secret));

export const readPinHash = async (userId: string): Promise<string | null> =>
  (await pool.query<{ pinHash: string | null }>('SELECT pin_hash AS "pinHash" FROM users WHERE id=$1', [userId])).rows[0]?.pinHash ?? null;

/** Checks the PIN, counting mistakes on the sessions this browser presented. */
export async function checkPin(userId: string, digests: string[], pin: string, pinHash: string | null, secret: string): Promise<PinResult> {
  if (pinHash === null) return { result: 'none' };
  // Counted before verifying: parallel or interrupted requests get no free attempt.
  const reserved = (await pool.query<{ failures: number }>(
    `UPDATE sessions SET pin_failures=pin_failures+1,
       pin_wait_until=now()+(($3::int[])[pin_failures+1])*interval '1 millisecond'
     WHERE user_id=$1 AND token_hash=ANY($2::text[]) AND pin_failures<$4
       AND (pin_wait_until IS NULL OR pin_wait_until<=now())
     RETURNING pin_failures AS failures`,
    [userId, digests, PIN_WAITS_MS, MAX_PIN_FAILURES],
  )).rows;
  if (!reserved.length) {
    const waitMs = Number((await pool.query<{ waitMs: string | null }>(
      `SELECT ceil(extract(epoch FROM max(pin_wait_until)-now())*1000) AS "waitMs"
       FROM sessions WHERE user_id=$1 AND token_hash=ANY($2::text[])`,
      [userId, digests],
    )).rows[0]?.waitMs ?? 0);
    if (waitMs > 0) return { result: 'wait', waitMs };
    return closeSessions(userId, digests);
  }
  if (await argon2.verify(pinHash, pin, options(secret))) {
    await pool.query(
      'UPDATE sessions SET pin_failures=0,pin_wait_until=NULL WHERE user_id=$1 AND token_hash=ANY($2::text[])',
      [userId, digests],
    );
    return { result: 'ok' };
  }
  const failures = Math.max(...reserved.map((row) => row.failures));
  if (failures >= MAX_PIN_FAILURES) return closeSessions(userId, digests);
  return { result: 'wrong', left: MAX_PIN_FAILURES - failures, waitMs: PIN_WAITS_MS[failures - 1]! };
}

async function closeSessions(userId: string, digests: string[]): Promise<PinResult> {
  await pool.query('DELETE FROM sessions WHERE user_id=$1 AND token_hash=ANY($2::text[])', [userId, digests]);
  return { result: 'exhausted' };
}
