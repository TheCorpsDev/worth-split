// @vitest-environment jsdom

import { afterEach,describe,expect,it } from 'vitest';
import { applyLanguage } from './language';
import { shownDecimal } from './money';
import { formatPrice,formatPriceTime,formatQuantity,holdingGain,investedSummary,isLate,latestPrice,parseQuantity,sanitizeQuantityInput,shortInstrumentName,totalCashback,worthCents } from './holdings';

describe('quantities',()=>{
  it('reads what is typed in Italian notation',()=>{
    expect(sanitizeQuantityInput('12.34567a')).toBe('12,34567');
    expect(sanitizeQuantityInput('0,1234567891')).toBe('0,12345678');
    expect(['12,34567','1','0,5',',5','007','3,'].map(parseQuantity)).toEqual(['12.34567','1','0.5','0.5','7','3']);
    expect(['','0','0,000',','].map(parseQuantity)).toEqual([null,null,null,null]);
    expect(formatQuantity('1234.5')).toBe('1.234,5');
  });
  it('shows prices with the decimals that matter',()=>{
    expect(['131.03','131','5.035','1234.56789'].map(formatPrice)).toEqual(['€131,03','€131,00','€5,035','€1.234,5678']);
  });
});

it('drops the legal part of a fund name',()=>{
  expect(shortInstrumentName('iShares Core MSCI World UCITS ETF USD (Acc)')).toBe('iShares Core MSCI World');
  expect(shortInstrumentName('Apple Inc.')).toBe('Apple Inc.');
});

it('values a quantity at a price, to the cent',()=>{
  expect(worthCents('2.5','131.03')).toBe(32758n);
  expect(worthCents('0.00000001','0.5')).toBe(0n);
  expect(worthCents('999999999','1234.56789')).toBe(123456788876543n);
});

it('does not take the cashback for a rise of the security',()=>{
  // 80 € messi, 20 € di cashback: a 105 € il titolo è salito del 5%, non del 31%.
  expect(holdingGain({valueCents:'10500',costCents:'8000',cashbackCents:'2000'})).toEqual({gainCents:500n,tenths:50n});
  expect(holdingGain({valueCents:'9000',costCents:'8000',cashbackCents:'2000'})).toEqual({gainCents:-1000n,tenths:-100n});
  // Un titolo preso solo con il cashback ha comunque una percentuale.
  expect(holdingGain({valueCents:'2100',costCents:'0',cashbackCents:'2000'})).toEqual({gainCents:100n,tenths:50n});
  expect(totalCashback([{cashbackCents:'2000'},{cashbackCents:'0'},{cashbackCents:'550'}])).toBe(2550n);
});

it('computes gains and the money still to invest',()=>{
  expect(holdingGain({valueCents:'11500',costCents:'10000',cashbackCents:'0'})).toEqual({gainCents:1500n,tenths:150n});
  expect(holdingGain({valueCents:null,costCents:'10000',cashbackCents:'0'})).toBeNull();
  expect(investedSummary([{costCents:'10000'},{costCents:'5000'}],'20000')).toEqual({costCents:15000n,toInvestCents:5000n,missingCents:0n});
  expect(investedSummary([{costCents:'10000'}],'9000')).toMatchObject({toInvestCents:0n,missingCents:1000n});
});

it('says when prices were read, Italian time',()=>{
  const now=new Date('2026-12-23T11:00:00Z');
  expect(formatPriceTime('2026-12-23T09:43:00Z',now)).toBe('di oggi alle 10:43');
  expect(formatPriceTime('2026-12-22T16:35:00Z',now)).toBe('del 22 dicembre alle 17:35');
  expect(latestPrice([{pricedAt:'2026-12-10T09:00:00Z'},{pricedAt:null},{pricedAt:'2026-12-23T09:43:00Z'}])).toBe('2026-12-23T09:43:00Z');
  expect(isLate('2026-12-10T09:00:00Z','2026-12-23T09:43:00Z')).toBe(true);
  expect(isLate('2026-12-22T09:00:00Z','2026-12-23T09:43:00Z')).toBe(false);
});

describe('quantities in the two languages',()=>{
  afterEach(()=>applyLanguage('it-IT',{remember:false}));
  it('never takes a lone separator for thousands: 1.250 shares are one and a quarter',()=>{
    for(const locale of ['it-IT','en-GB'] as const){
      applyLanguage(locale,{remember:false});
      expect(['1.250','1,250'].map(typed=>parseQuantity(sanitizeQuantityInput(typed)))).toEqual(['1.250','1.250']);
      expect(['1.250,5','1,250.5'].map(typed=>parseQuantity(sanitizeQuantityInput(typed)))).toEqual(['1250.5','1250.5']);
      expect(parseQuantity(sanitizeQuantityInput('1.250.000'))).toBe('1250000');
    }
  });
  it('shows quantities, prices and times in English',()=>{
    applyLanguage('en-GB',{remember:false});
    expect(formatQuantity('1234.5')).toBe('1,234.5');
    expect(shownDecimal(sanitizeQuantityInput('12.34567'))).toBe('12.34567');
    expect(['131.03','1234.56789'].map(formatPrice)).toEqual(['€131.03','€1,234.5678']);
    const now=new Date('2026-12-23T12:00:00Z');
    expect(formatPriceTime('2026-12-23T09:43:00Z',now)).toMatch(/today at 10:43$/);
    expect(formatPriceTime('2026-12-22T16:35:00Z',now)).toMatch(/22 December at 17:35$/);
  });
});
