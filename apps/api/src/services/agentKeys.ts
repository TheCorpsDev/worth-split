import { createHash, randomBytes } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { UserRole } from '../auth.js';
import { emailTexts } from '../i18n/emails.js';
import { localeColumnU, type Locale } from '../i18n/locale.js';
import type { MailMessage } from './mailer.js';
import { message, momentText, type Recipient } from './passwordLinks.js';

type Db = Pick<Pool | PoolClient, 'query'>;

export const MAX_AGENT_KEYS = 10;
/** How long a key lasts; null never expires. */
export const KEY_LIFETIMES = { '90_days': '90 days', '1_year': '1 year', never: null } as const;
export type KeyLifetime = keyof typeof KEY_LIFETIMES;

export type AgentKey = { id: string; name: string; lastFour: string; createdAt: Date; expiresAt: Date | null; lastUsedAt: Date | null };
/** Who is calling with a key. The key itself never travels past the check. */
export type Agent = { keyId: string; userId: string; role: UserRole; locale: Locale };

const keyColumns = `id,name,last_four AS "lastFour",created_at AS "createdAt",expires_at AS "expiresAt",last_used_at AS "lastUsedAt"`;
const digest = (key: string) => createHash('sha256').update(key).digest('hex');
/** 32 random bytes after a prefix that secret scanners, and people, can recognise. */
const keyPattern = /^wsp_[A-Za-z0-9_-]{43}$/;

export async function listAgentKeys(db: Db, userId: string): Promise<AgentKey[]> {
  return (await db.query<AgentKey>(`SELECT ${keyColumns} FROM agent_keys WHERE user_id=$1 ORDER BY created_at DESC,id`, [userId])).rows;
}

/**
 * Creates a key and returns it, the only time it can be read. `passwordHash` is
 * the one the password was just checked against: with the account locked, a
 * password changed in the meantime refuses the key instead of leaving alive one
 * that change should have revoked. The lock also makes the limit exact.
 */
export async function createAgentKey(client: PoolClient, input: { userId: string; passwordHash: string; name: string; lifetime: KeyLifetime }): Promise<{ key: AgentKey; token: string } | 'PASSWORD_CHANGED' | 'LIMIT_REACHED'> {
  const account = await client.query('SELECT 1 FROM users WHERE id=$1 AND password_hash=$2 AND is_active AND NOT must_change_password FOR UPDATE', [input.userId, input.passwordHash]);
  if (!account.rowCount) return 'PASSWORD_CHANGED';
  const kept = (await client.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM agent_keys WHERE user_id=$1', [input.userId])).rows[0]!;
  if (kept.count >= MAX_AGENT_KEYS) return 'LIMIT_REACHED';
  const token = `wsp_${randomBytes(32).toString('base64url')}`;
  const key = (await client.query<AgentKey>(
    `INSERT INTO agent_keys(user_id,name,token_hash,last_four,expires_at) VALUES($1,$2,$3,$4,now()+$5::interval) RETURNING ${keyColumns}`,
    [input.userId, input.name, digest(token), token.slice(-4), KEY_LIFETIMES[input.lifetime]],
  )).rows[0]!;
  return { key, token };
}

export async function revokeAgentKey(db: Db, userId: string, keyId: string): Promise<boolean> {
  return ((await db.query('DELETE FROM agent_keys WHERE id=$1 AND user_id=$2', [keyId, userId])).rowCount ?? 0) > 0;
}

/** Goes with closing the sessions of an account: a key must not outlive the password it was created with. */
export async function revokeAgentKeys(db: Pick<PoolClient, 'query'>, userId: string): Promise<void> {
  await db.query('DELETE FROM agent_keys WHERE user_id=$1', [userId]);
}

/** The account an `Authorization` header gives access to, or null. */
export async function agentFor(db: Db, authorization: string | undefined): Promise<Agent | null> {
  const token = /^Bearer +(\S+)$/i.exec(authorization ?? '')?.[1];
  if (!token || !keyPattern.test(token)) return null;
  const agent = (await db.query<Agent & { unseen: boolean }>(
    `SELECT k.id AS "keyId",k.user_id AS "userId",u.role,${localeColumnU},
            (k.last_used_at IS NULL OR k.last_used_at<now()-interval '1 minute') AS unseen
     FROM agent_keys k JOIN users u ON u.id=k.user_id
     WHERE k.token_hash=$1 AND (k.expires_at IS NULL OR k.expires_at>now()) AND u.is_active AND NOT u.must_change_password`,
    [digest(token)],
  )).rows[0];
  if (!agent) return null;
  // At most one write a minute, however many questions are asked.
  if (agent.unseen) await db.query('UPDATE agent_keys SET last_used_at=now() WHERE id=$1', [agent.keyId]);
  return { keyId: agent.keyId, userId: agent.userId, role: agent.role, locale: agent.locale };
}

export function agentKeyCreatedEmail(recipient: Recipient, name: string, when = new Date()): MailMessage {
  const texts = emailTexts(recipient.locale).agentKeyCreated;
  return message('agent_key_created', recipient, texts.title, [texts.body(momentText(recipient.locale, when), name), texts.unexpected]);
}
