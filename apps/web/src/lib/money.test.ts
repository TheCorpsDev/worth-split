// @vitest-environment jsdom

import { afterEach,describe,expect,it } from 'vitest';
import { applyLanguage,type Locale } from './language';
import { centsToInput,eurosToCents,formatEuro,formatEuroCompact,formatMoney,formatPercent,normalizePercentageInput,percent,safeCents,sanitizeDecimalInput,sanitizePercentageInput,shownDecimal } from './money';
describe('money UI helpers',()=>{
  it('parses Italian decimals',()=>expect(eurosToCents('17,50')).toBe('1750'));
  it('rejects excess precision',()=>expect(()=>eurosToCents('1,001')).toThrow());
  it('calculates a stable percentage',()=>expect(percent('1','3')).toBe(33.3));
  it('formats cents without floating point rounding',()=>{
    expect(formatEuro('4823050')).toBe('€48.230,50');
    expect(formatEuro('900719925474099312')).toBe('€9.007.199.254.740.993,12');
    expect(formatEuro('-4500')).toBe('−€45,00');
    expect(formatEuro('15000',false,{sign:true})).toBe('+€150,00');
    expect(formatEuro('15000',true)).toBe('••••••');
  });
  it('treats invalid input as zero cents',()=>{
    expect(safeCents('12,5')).toBe(1250n);
    expect(safeCents('abc')).toBe(0n);
  });
});

describe('amounts in the two languages',()=>{
  const speak=(locale:Locale)=>applyLanguage(locale,{remember:false});
  afterEach(()=>speak('it-IT'));

  /** Ciò che c'è scritto nel campo → centesimi, in italiano e in inglese. */
  const cases:[string,string,string][]=[
    ['1250','125000','125000'],
    ['17,50','1750','1750'],
    ['17.50','1750','1750'],
    // Un solo separatore con tre cifre dopo: sono migliaia solo se è quello delle migliaia della lingua.
    ['1.250','125000','125'],
    ['1,250','125','125000'],
    ['1.250,50','125050','125050'],
    ['1,250.50','125050','125050'],
    ['1.250.000','125000000','125000000'],
    ['1,250,000','125000000','125000000'],
    ['12.345.678,9','1234567890','1234567890'],
    ['€ 1.250,50','125050','125050'],
    ['0,500','50','50'],
    ['0.500','50','50'],
    [',5','0','0'],
    ['','0','0'],
  ];
  it.each(cases)('reads "%s"',(typed,italian,english)=>{
    speak('it-IT');
    expect(safeCents(sanitizeDecimalInput(typed)).toString()).toBe(italian);
    speak('en-GB');
    expect(safeCents(sanitizeDecimalInput(typed)).toString()).toBe(english);
  });

  /** Una cifra alla volta, ripartendo ogni volta da ciò che il campo mostra. */
  const type=(keys:string)=>[...keys].reduce((state,key)=>sanitizeDecimalInput(shownDecimal(state)+key),'');
  it('never turns into thousands while typing: the third decimal just does not fit',()=>{
    for(const locale of ['it-IT','en-GB'] as const){
      speak(locale);
      expect(type('1250,5')).toBe('1250,5');
      expect(type('1250.5')).toBe('1250,5');
      expect(type('1,250')).toBe('1,25');
      expect(type('1.250')).toBe('1,25');
    }
  });

  it('keeps the amount already written when the language changes halfway',()=>{
    speak('it-IT');
    const typed=type('1250,5');
    expect(shownDecimal(typed)).toBe('1250,5');
    speak('en-GB');
    expect(shownDecimal(typed)).toBe('1250.5');
    expect(sanitizeDecimalInput(shownDecimal(typed))).toBe(typed);
    expect(eurosToCents(typed)).toBe('125050');
  });

  it('reads back every amount it writes, however large',()=>{
    for(const locale of ['it-IT','en-GB'] as const){
      speak(locale);
      for(const cents of ['0','5','50','100','125000','125050','900719925474099312']){
        expect(eurosToCents(sanitizeDecimalInput(shownDecimal(centsToInput(cents)))),`${locale} ${cents}`).toBe(cents);
        expect(safeCents(sanitizeDecimalInput(formatEuro(cents))).toString(),`${locale} ${cents}`).toBe(cents);
      }
    }
  });

  it('has no thousands in a percentage',()=>{
    for(const locale of ['it-IT','en-GB'] as const){
      speak(locale);
      expect(sanitizePercentageInput('33.333')).toBe('33,33');
      expect(sanitizePercentageInput('33,333')).toBe('33,33');
      expect(normalizePercentageInput('12.50')).toBe('12,5');
    }
  });

  it('writes amounts the way each language does, always in euros',()=>{
    speak('en-GB');
    expect(formatEuro('4823050')).toBe('€48,230.50');
    expect(formatEuro('900719925474099312')).toBe('€9,007,199,254,740,993.12');
    expect(formatEuroCompact('4823000')).toBe('€48,230');
    expect(formatMoney('4823050')).toBe('€48,230.50');
    expect(formatPercent(12.5)).toBe('12.5%');
    speak('it-IT');
    expect(formatPercent(12.5)).toBe('12,5%');
  });
});
