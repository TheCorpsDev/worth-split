import { z } from 'zod';
import { holdingGain } from '../../domain/marketValue.js';
import { total } from '../../domain/money.js';
import { romeDate } from '../../services/plannedDueReminders.js';
import { readDashboard } from '../../services/reads/dashboard.js';
import { readHoldings, type HoldingRow } from '../../services/reads/holdings.js';
import { defineTool, percentOf, type ToolContext } from '../kit.js';
import { investedTotals, marketValueView } from '../views.js';

function holdingView({ money }: ToolContext, holding: HoldingRow) {
  const gain = holdingGain(holding);
  return {
    name: holding.name, isin: holding.isin, quantity: holding.quantity, cost: money(holding.costCents), cashback: money(holding.cashbackCents),
    value: holding.valueCents === null ? null : money(holding.valueCents), gain: gain && money(gain.gainCents), gainPercent: gain && percentOf(gain.gainTenths),
    priceEur: holding.priceEur, pricedOn: holding.pricedAt && romeDate(holding.pricedAt),
  };
}

export const getInvestments = defineTool({
  name: 'get_investments',
  description: 'Buckets followed at market value: money paid in, value, gain and, when prices are automatic, each security with the date of its last price. '
    + 'Prices can be days old: give their date. Past gains say nothing about future ones, and this is not financial advice. '
    + 'The gain of a security leaves its cashback out, the gain of the bucket includes it.',
  input: z.strictObject({}),
  run: async (context) => {
    const { db, userId, today, money } = context;
    const { buckets } = await readDashboard(db, userId, today);
    const followed = [];
    for (const bucket of buckets.filter((item) => item.valueTracking !== null)) {
      const holdings = bucket.valueTracking === 'automatic' ? await readHoldings(db, userId, bucket.id) : [];
      const left = BigInt(bucket.balanceCents) - total(holdings.map((holding) => BigInt(holding.costCents)));
      followed.push({
        bucket: bucket.name, includedInNetWorth: bucket.includeInTotal, valueFrom: bucket.valueTracking === 'automatic' ? 'prices' : 'typed by hand',
        paidIn: money(bucket.balanceCents), marketValue: marketValueView(context, bucket),
        notInvestedYet: bucket.valueTracking === 'automatic' ? money(left > 0n ? left : 0n) : null,
        securities: holdings.map((holding) => holdingView(context, holding)),
      });
    }
    return {
      today, total: investedTotals(context, buckets), buckets: followed,
      notFollowed: buckets.filter((bucket) => bucket.valueTracking === null && (bucket.type === 'investment' || bucket.type === 'pension')).map((bucket) => ({ bucket: bucket.name, paidIn: money(bucket.balanceCents) })),
    };
  },
});
