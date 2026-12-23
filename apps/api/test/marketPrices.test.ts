import { describe, expect, it, vi } from 'vitest';
import { isValidIsin } from '../src/services/isin.js';
import { fetchQuote, findInstrument } from '../src/services/marketPrices.js';
import { isTradingTime } from '../src/services/priceJob.js';

const now = new Date('2026-12-23T10:00:00Z');
const seconds = Math.floor(now.getTime() / 1000) - 900;
const chart = (currency: string, price: number, at = seconds) => ({ chart: { result: [{ meta: { currency, regularMarketPrice: price, regularMarketTime: at } }] } });
const exchange = (isin: string, lastPrice: number, at = '2026-12-23T09:45:00Z') => ({ isin, lastPrice, timestampLastPrice: at });

/** Answers by the first matching part of the address; anything else is a 404. */
function source(answers: Record<string, unknown>) {
  return vi.fn(async (url: string) => {
    const key = Object.keys(answers).find((part) => url.includes(part));
    return key ? new Response(JSON.stringify(answers[key])) : new Response('no', { status: 404 });
  }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

describe('ISIN', () => {
  it('accepts real codes and refuses typos', () => {
    for (const isin of ['IE00B4L5Y983', 'US0378331005', 'GB0005405286', 'IT0003128367', 'FR0000120271']) expect(isValidIsin(isin)).toBe(true);
    for (const isin of ['IE00B4L5Y984', 'IE00B4L5Y98', 'ie00b4l5y983', '', 'IE00B4L5Y983&x']) expect(isValidIsin(isin)).toBe(false);
  });
});

describe('prices', () => {
  it('takes the euro price of the exchange first, with the name found by ISIN', async () => {
    const fetcher = source({ 'mic=XETR': exchange('IE00B4L5Y983', 131.03), search: { quotes: [{ symbol: 'IWDA.L', longname: 'iShares III plc - iShares Core MSCI World UCITS ETF' }] } });
    expect(await findInstrument('IE00B4L5Y983', fetcher, now)).toEqual({ isin: 'IE00B4L5Y983', symbol: 'IWDA.L', name: 'iShares Core MSCI World UCITS ETF', priceEur: '131.03000000', pricedAt: new Date('2026-12-23T09:45:00Z') });
  });

  it('falls back to the other source, skipping a listing nobody trades any more', async () => {
    const fetcher = source({ search: { quotes: [{ symbol: 'TTE.MI', shortname: 'TotalEnergies' }, { symbol: 'TTE.PA' }] }, 'TTE.MI': chart('EUR', 41.5, seconds - 90 * 86_400), 'TTE.PA': chart('EUR', 55.25) });
    expect(await findInstrument('FR0000120271', fetcher, now)).toMatchObject({ symbol: 'TTE.PA', name: 'TotalEnergies', priceEur: '55.25000000' });
  });

  it('converts dollars and pence to euro', async () => {
    const answers = { 'IWDA.L': chart('USD', 140), 'HSBA.L': chart('GBp', 1200), 'EURUSD%3DX': chart('USD', 1.0688), 'EURGBP%3DX': chart('GBP', 0.8) };
    expect((await fetchQuote('IE00B4L5Y983', 'IWDA.L', source(answers), now))?.priceEur).toBe('130.98802395');
    expect((await fetchQuote('GB0005405286', 'HSBA.L', source(answers), now))?.priceEur).toBe('15.00000000');
    // Without the exchange rate there is no price, never a wrong one.
    expect(await fetchQuote('IE00B4L5Y983', 'IWDA.L', source({ 'IWDA.L': chart('USD', 140) }), now)).toBeNull();
  });

  it('has no price when sources are down, answer for another security or change format', async () => {
    expect(await findInstrument('IE00B4L5Y983', vi.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch, now)).toBeNull();
    expect(await fetchQuote('IE00B4L5Y983', null, source({ 'mic=': exchange('US0378331005', 10) }), now)).toBeNull();
    expect(await fetchQuote('IE00B4L5Y983', null, source({ 'mic=': { isin: 'IE00B4L5Y983', lastPrice: '131' } }), now)).toBeNull();
    expect(await fetchQuote('IE00B4L5Y983', null, source({ 'mic=': exchange('IE00B4L5Y983', 0) }), now)).toBeNull();
  });
});

it('asks for prices on weekdays while the exchanges are open, Italian time', () => {
  expect(isTradingTime(new Date('2026-12-23T08:00:00Z'))).toBe(true);
  expect(isTradingTime(new Date('2026-12-23T07:59:00Z'))).toBe(false);
  expect(isTradingTime(new Date('2026-12-23T17:15:00Z'))).toBe(true);
  expect(isTradingTime(new Date('2026-12-23T17:16:00Z'))).toBe(false);
  expect(isTradingTime(new Date('2026-12-26T10:00:00Z'))).toBe(false);
  expect(isTradingTime(new Date('2026-07-01T07:00:00Z'))).toBe(true);
  expect(isTradingTime(new Date('2026-12-22T23:30:00Z'))).toBe(false);
});
