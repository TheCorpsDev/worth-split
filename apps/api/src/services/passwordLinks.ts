import { createHash, randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';
import { emailTexts } from '../i18n/emails.js';
import { defaultLocale, type Locale } from '../i18n/locale.js';
import type { MailKind, MailMessage } from './mailer.js';

export type PasswordTokenPurpose = 'invite' | 'reset';

// An invitation may wait a few days in the inbox; a reset link is used at once.
const lifetimes: Record<PasswordTokenPurpose, string> = { invite: '7 days', reset: '1 hour' };

export const passwordTokenDigest = (token: string) => createHash('sha256').update(token).digest('hex');

/** Replaces any pending link of the user with a new one and returns its token. */
export async function issuePasswordToken(client: Pick<PoolClient, 'query'>, userId: string, purpose: PasswordTokenPurpose): Promise<string> {
  await client.query('DELETE FROM password_tokens WHERE user_id=$1', [userId]);
  return addPasswordToken(client, userId, purpose);
}

/**
 * Aggiunge un link di reset accanto a quelli in sospeso. Lo può chiedere
 * chiunque conosca l'email: non deve poter annullare un invito o un link già
 * spedito. I reset precedenti si tolgono con `dropOlderResets`, a invio riuscito.
 */
export async function issueRequestedReset(client: Pick<PoolClient, 'query'>, userId: string): Promise<string> {
  await client.query('DELETE FROM password_tokens WHERE user_id=$1 AND expires_at<=now()', [userId]);
  return addPasswordToken(client, userId, 'reset');
}

export async function dropOlderResets(db: Pick<PoolClient, 'query'>, token: string): Promise<void> {
  await db.query(
    `DELETE FROM password_tokens old USING password_tokens sent
     WHERE sent.token_hash=$1 AND old.user_id=sent.user_id AND old.purpose='reset' AND old.created_at<sent.created_at`,
    [passwordTokenDigest(token)],
  );
}

async function addPasswordToken(client: Pick<PoolClient, 'query'>, userId: string, purpose: PasswordTokenPurpose): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await client.query(
    `INSERT INTO password_tokens(user_id,token_hash,purpose,expires_at) VALUES($1,$2,$3,now()+$4::interval)`,
    [userId, passwordTokenDigest(token), purpose, lifetimes[purpose]],
  );
  return token;
}

// The token travels in the fragment: browsers never send it to the server, so
// it cannot end up in proxy access logs or in a Referer header.
// The page has no session to ask for the language of the account: a link
// without one is Italian, like every link sent before there was a choice.
export const passwordLink = (appOrigin: string, token: string, locale: Locale) =>
  `${appOrigin.replace(/\/+$/, '')}/reimposta-password#token=${token}${locale === defaultLocale ? '' : `&lang=${locale.slice(0, 2)}`}`;

export type Recipient = { email: string; firstName: string | null; /** Lingua in cui arriva l'email. */ locale: Locale };

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

// The logo is fetched from the application itself, so it only shows when the
// public address is known (set once at start-up).
let brandOrigin: string | undefined;
export function setEmailBrandOrigin(origin: string | undefined): void { brandOrigin = origin?.replace(/\/+$/, ''); }

// The app icon, with no lettering. Without a known public address there is nothing to fetch it from.
const brandHeader = () => brandOrigin
  ? `<p style="margin:0 0 24px"><img src="${escapeHtml(brandOrigin)}/branding/logo-192.png" width="48" height="48" alt="WorthSplit" style="display:block;border:0;border-radius:12px"></p>`
  : '';

type MessageOptions = { /** Show the link as text under the button; useless when the link is just the app address. */ fallbackLink?: boolean };

function layout(locale: Locale, title: string, paragraphs: string[], action?: { label: string; url: string }, footer?: string, options: MessageOptions = {}): string {
  const body = paragraphs.map((text) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#334155">${escapeHtml(text)}</p>`).join('');
  const fallback = options.fallbackLink === false ? '' : `
       <p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:#64748b">${escapeHtml(emailTexts(locale).fallbackLink)}<br><span style="word-break:break-all">${escapeHtml(action?.url ?? '')}</span></p>`;
  const button = action
    ? `<p style="margin:24px 0"><a href="${escapeHtml(action.url)}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 24px;border-radius:8px">${escapeHtml(action.label)}</a></p>${fallback}`
    : '';
  const note = footer ? `<p style="margin:24px 0 0;font-size:13px;line-height:1.5;color:#94a3b8">${escapeHtml(footer)}</p>` : '';
  return `<!DOCTYPE html><html lang="${locale.slice(0, 2)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:32px 16px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px">
${brandHeader()}<h1 style="margin:0 0 16px;font-size:22px;color:#0f172a">${escapeHtml(title)}</h1>${body}${button}${note}
</div></body></html>`;
}

/** Un'email nella lingua di chi la riceve; il saluto lo mette lei. */
export function message(kind: MailKind, recipient: Recipient, title: string, body: string[], action?: { label: string; url: string }, footer?: string, options?: MessageOptions): MailMessage {
  const paragraphs = [emailTexts(recipient.locale).greeting(recipient.firstName), ...body];
  const text = [...paragraphs, ...(action ? [`${action.label}: ${action.url}`] : []), ...(footer ? [footer] : [])].join('\n\n');
  return { kind, to: recipient.email, subject: `${title} — Worth Split`, text, html: layout(recipient.locale, title, paragraphs, action, footer, options) };
}

/** Un'email con un solo messaggio e il pulsante che porta alla scelta della password. */
function linkEmail(kind: MailKind, recipient: Recipient, texts: { title: string; body: string; action: string; footer: string }, url: string): MailMessage {
  return message(kind, recipient, texts.title, [texts.body], { label: texts.action, url }, texts.footer);
}
export const inviteEmail = (recipient: Recipient, url: string) => linkEmail('invite', recipient, emailTexts(recipient.locale).invite, url);
export const resetEmail = (recipient: Recipient, url: string) => linkEmail('password_reset', recipient, emailTexts(recipient.locale).reset, url);

/** Quando è successo qualcosa, nell'ora italiana: "29 dicembre 2026 alle ore 13:40". */
export const momentText = (locale: Locale, when: Date) => new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Rome' }).format(when);

// Sent to the previous address: the new one is left out, so a mailbox that
// is no longer the owner's does not learn where the account went.
export function emailChangedEmail(recipient: Recipient, when = new Date()): MailMessage {
  const texts = emailTexts(recipient.locale).emailChanged;
  return message('email_changed', recipient, texts.title, [texts.body(momentText(recipient.locale, when)), texts.unexpected]);
}

export function passwordChangedEmail(recipient: Recipient, by: 'user' | 'admin', when = new Date()): MailMessage {
  const texts = emailTexts(recipient.locale).passwordChanged;
  const at = momentText(recipient.locale, when);
  return message('password_changed', recipient, texts.title, [by === 'admin' ? texts.byAdmin(at) : texts.byUser(at), texts.unexpected]);
}
