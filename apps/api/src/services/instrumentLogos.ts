import type { Pool } from 'pg';

/** Il tema dell'app per cui il logo è disegnato. */
export const LOGO_THEMES = ['dark', 'light'] as const;
export type LogoTheme = (typeof LOGO_THEMES)[number];

const TIMEOUT_MS = 8_000;
const MAX_BYTES = 64 * 1024;

const ELEMENTS = new Set(['svg', 'g', 'defs', 'path', 'rect', 'circle', 'ellipse', 'line', 'polygon', 'polyline', 'clipPath', 'mask', 'linearGradient', 'radialGradient', 'stop', 'title', 'desc']);
const TAG = /<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z][a-zA-Z0-9:-]*="[^"<>&]*")*)\s*\/?>/g;
const ATTRIBUTE = /([a-zA-Z][a-zA-Z0-9:-]*)="([^"]*)"/g;

function isSafeAttribute(name: string, value: string): boolean {
  if (name === 'xmlns') return value === 'http://www.w3.org/2000/svg';
  if (name === 'xmlns:xlink') return value === 'http://www.w3.org/1999/xlink';
  if (name === 'style') return /^mask-type:\s*(alpha|luminance);?$/.test(value);
  if (/^on|href|src|:/i.test(name)) return false;
  // Un riferimento può puntare solo a un elemento dello stesso disegno.
  return !/url\s*\(/i.test(value) || /^url\(#[\w-]+\)$/.test(value);
}

/**
 * Il disegno arriva da fuori e lo serviamo dal nostro indirizzo: passa solo se è
 * fatto di forme e colori. Script, collegamenti, stili, immagini e testo libero lo fanno scartare.
 */
export function isSafeSvg(svg: string): boolean {
  if (!svg.startsWith('<svg') || Buffer.byteLength(svg) > MAX_BYTES) return false;
  let safe = true;
  const rest = svg.replace(TAG, (_tag, _closing: string, element: string, attributes: string) => {
    if (!ELEMENTS.has(element)) safe = false;
    for (const [, name, value] of attributes.matchAll(ATTRIBUTE)) if (!isSafeAttribute(name!, value!)) safe = false;
    return '';
  });
  return safe && !/[<>&]/.test(rest);
}

/**
 * Chiede il logo all'archivio pubblico di Trade Republic: all'esterno va solo l'ISIN.
 * null = il logo non c'è o non è accettabile; un errore temporaneo invece lancia, così si riprova.
 */
export async function fetchLogo(isin: string, theme: LogoTheme, fetcher: typeof fetch = fetch): Promise<string | null> {
  const response = await fetcher(`https://assets.traderepublic.com/img/logos/${isin}/v2/${theme}.min.svg`, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error' });
  if (response.status === 403 || response.status === 404) return null;
  if (!response.ok) throw new Error(`LOGO_SOURCE_${response.status}`);
  if (!response.headers.get('content-type')?.startsWith('image/svg+xml')) return null;
  if (Number(response.headers.get('content-length')) > MAX_BYTES) return null;
  const svg = (await response.text()).trim();
  return isSafeSvg(svg) ? svg : null;
}

/** Il logo salvato; la prima volta lo scarica. Un logo che non c'era si richiede dopo un mese. */
export async function instrumentLogo(db: Pick<Pool, 'query'>, isin: string, theme: LogoTheme, find = fetchLogo): Promise<string | null> {
  const known = await db.query<{ svg: string | null }>(
    "SELECT svg FROM instrument_logos WHERE isin=$1 AND theme=$2 AND (svg IS NOT NULL OR checked_at>now()-interval '30 days')", [isin, theme]);
  if (known.rows[0]) return known.rows[0].svg;
  let svg: string | null;
  try { svg = await find(isin, theme); } catch { return null; }
  await db.query('INSERT INTO instrument_logos(isin,theme,svg) VALUES($1,$2,$3) ON CONFLICT (isin,theme) DO UPDATE SET svg=COALESCE(EXCLUDED.svg,instrument_logos.svg),checked_at=now()', [isin, theme, svg]);
  // Titoli cercati e mai aggiunti; chi è stato tolto resta nei movimenti e tiene il logo.
  await db.query(
    `DELETE FROM instrument_logos l WHERE checked_at<now()-interval '1 day'
     AND NOT EXISTS(SELECT 1 FROM bucket_holdings h WHERE h.isin=l.isin) AND NOT EXISTS(SELECT 1 FROM holding_movements m WHERE m.isin=l.isin)`);
  return svg;
}
