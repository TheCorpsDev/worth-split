import { z } from 'zod';
import { observeSource, type PriceSource } from './priceSourceStats.js';

/**
 * Public prices of securities, looked up by ISIN. Only the ISIN (or the symbol
 * found from it) leaves the server: never quantities, amounts or accounts.
 *
 * The Frankfurt exchange comes first because it is keyed by ISIN and always in
 * euro; Yahoo Finance covers what is not traded there. Neither is an official
 * interface, so every answer is validated and a missing price is a normal case.
 */
export type Quote = { priceEur: string; pricedAt: Date };
export type Instrument = Quote & { isin: string; symbol: string | null; name: string | null };
type Fetch = typeof fetch;

const TIMEOUT_MS = 8_000;
/** A listing nobody trades any more keeps answering with its last price: older than this, it is not a price. */
const MAX_AGE_MS = 10 * 86_400_000;
const SCALE = 8;
const ONE = 10n ** BigInt(SCALE);

const price = z.number().positive().finite();
const frankfurtSchema = z.object({ isin: z.string(), lastPrice: price, timestampLastPrice: z.string() });
const chartSchema = z.object({ chart: z.object({ result: z.array(z.object({ meta: z.object({
  currency: z.string(), regularMarketPrice: price, regularMarketTime: z.number().int().positive(),
}) })).min(1) }) });
const searchSchema = z.object({ quotes: z.array(z.object({ symbol: z.string().regex(/^[A-Z0-9.^=-]{1,30}$/), longname: z.string().optional(), shortname: z.string().optional() }).catch({ symbol: '' })) });

/** Decimal number to an integer with 8 decimals, without floating point arithmetic. */
function scaled(value: number): bigint {
  const [whole, fraction = ''] = value.toFixed(SCALE).split('.');
  return BigInt(whole!) * ONE + BigInt(fraction.padEnd(SCALE, '0'));
}
const decimal = (value: bigint) => `${value / ONE}.${(value % ONE).toString().padStart(SCALE, '0')}`;

async function getJson(fetcher: Fetch, url: string): Promise<unknown> {
  const response = await fetcher(url, { headers: { 'user-agent': 'Mozilla/5.0', accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error' });
  if (!response.ok) throw new Error(`PRICE_SOURCE_${response.status}`);
  // La Borsa di Francoforte risponde così, con 200, per un titolo che non quota.
  const body = await response.text();
  if (!body) throw new Error('PRICE_SOURCE_EMPTY');
  return JSON.parse(body);
}
/** A source that is down, blocked or changed is the same as one without the price. */
const orNull = <T>(source: PriceSource, work: Promise<T | null>): Promise<T | null> => observeSource(source, work).catch(() => null);
const recent = (at: Date, now: Date) => !Number.isNaN(at.getTime()) && now.getTime() - at.getTime() < MAX_AGE_MS;

async function frankfurtQuote(fetcher: Fetch, isin: string, market: 'XETR' | 'XFRA', now: Date): Promise<Quote | null> {
  const data = frankfurtSchema.parse(await getJson(fetcher, `https://api.boerse-frankfurt.de/v1/data/quote_box/single?isin=${isin}&mic=${market}`));
  const pricedAt = new Date(data.timestampLastPrice);
  return data.isin === isin && recent(pricedAt, now) ? { priceEur: decimal(scaled(data.lastPrice)), pricedAt } : null;
}

async function yahooChart(fetcher: Fetch, symbol: string) {
  const data = chartSchema.parse(await getJson(fetcher, `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d`));
  const { meta } = data.chart.result[0]!;
  return { currency: meta.currency, price: scaled(meta.regularMarketPrice), at: new Date(meta.regularMarketTime * 1000) };
}

async function yahooQuote(fetcher: Fetch, symbol: string, now: Date): Promise<Quote | null> {
  const quote = await yahooChart(fetcher, symbol);
  if (!recent(quote.at, now)) return null;
  if (quote.currency === 'EUR') return { priceEur: decimal(quote.price), pricedAt: quote.at };
  // London quotes in pence.
  const pence = quote.currency === 'GBp';
  const currency = pence ? 'GBP' : quote.currency;
  if (!/^[A-Z]{3}$/.test(currency)) return null;
  const rate = await yahooChart(fetcher, `EUR${currency}=X`);
  if (rate.currency !== currency || !recent(rate.at, now)) return null;
  const converted = quote.price * ONE / rate.price / (pence ? 100n : 1n);
  return converted > 0n ? { priceEur: decimal(converted), pricedAt: quote.at } : null;
}

/** "Amundi Index Solutions - Amundi Core MSCI World" says the fund twice: the part after the dash is the name. */
const shortName = (name: string) => (name.split(' - ').at(-1) || name).trim().slice(0, 80);

async function yahooSearch(fetcher: Fetch, isin: string) {
  const data = searchSchema.parse(await getJson(fetcher, `https://query1.finance.yahoo.com/v1/finance/search?q=${isin}&quotesCount=6&newsCount=0`));
  const found = data.quotes.filter((item) => item.symbol);
  const name = found.map((item) => item.longname ?? item.shortname).find(Boolean);
  return { symbols: found.map((item) => item.symbol), name: name ? shortName(name) : null };
}

/** Price of a security already known: its symbol, when there is one, avoids a new search. */
export async function fetchQuote(isin: string, symbol: string | null, fetcher: Fetch = fetch, now = new Date()): Promise<Quote | null> {
  return await orNull('frankfurt', frankfurtQuote(fetcher, isin, 'XETR', now))
    ?? (symbol ? await orNull('yahoo', yahooQuote(fetcher, symbol, now)) : null)
    ?? await orNull('frankfurt', frankfurtQuote(fetcher, isin, 'XFRA', now));
}

/** Finds a security by ISIN with its name and price in euro, or null when no source has a price for it. */
export async function findInstrument(isin: string, fetcher: Fetch = fetch, now = new Date()): Promise<Instrument | null> {
  const [exchange, search] = await Promise.all([
    orNull('frankfurt', frankfurtQuote(fetcher, isin, 'XETR', now)),
    orNull('yahoo', yahooSearch(fetcher, isin)),
  ]);
  const name = search?.name ?? null;
  if (exchange) return { isin, name, symbol: search?.symbols[0] ?? null, ...exchange };
  for (const symbol of search?.symbols ?? []) {
    const quote = await orNull('yahoo', yahooQuote(fetcher, symbol, now));
    if (quote) return { isin, name, symbol, ...quote };
  }
  const floor = await orNull('frankfurt', frankfurtQuote(fetcher, isin, 'XFRA', now));
  return floor && { isin, name, symbol: null, ...floor };
}
