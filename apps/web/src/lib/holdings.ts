import { common } from '../i18n/common';
import { labels } from '../i18n/labels';
import type { Holding } from '../types';
import { dateFormat,decimalSeparator,groupDigits } from './language';
import { gainTenths } from './marketValue';
import { readDecimal } from './money';

const QUANTITY_DECIMALS=8;

/**
 * "12,34567" while typing: digits, one comma, at most 8 decimals. Shares often have
 * three or more, so a lone separator is the decimal one: "1.250" is one share and a quarter.
 */
export function sanitizeQuantityInput(value:string):string{
  const [whole='',fraction]=readDecimal(value).split(',');
  return fraction===undefined?whole.slice(0,9):`${whole.slice(0,9)},${fraction.slice(0,QUANTITY_DECIMALS)}`;
}
/** The decimal string the API expects, or null when it is not a positive quantity. */
export function parseQuantity(value:string):string|null{
  const match=/^(\d*)(?:,(\d*))?$/.exec(value.trim());
  if(!match||!/[1-9]/.test(value))return null;
  const whole=(match[1]??'').replace(/^0+(?=\d)/,'')||'0';
  return match[2]?`${whole}.${match[2]}`:whole;
}
/** "12.34567" as "12,34567", or as it is in English. */
export function formatQuantity(value:string):string{
  const [whole='0',fraction]=value.split('.');
  const grouped=groupDigits(whole);
  return fraction?`${grouped}${decimalSeparator()}${fraction}`:grouped;
}
/** The quantity as a field keeps it (see `money.ts`), without grouping. */
export const quantityToInput=(value:string)=>value.replace('.',',');

/** A price per share, with two decimals or up to four when they matter: "€131,03", "€5,035". */
export function formatPrice(priceEur:string):string{
  const [whole='0',fraction='']=priceEur.split('.');
  const decimals=fraction.slice(0,4).replace(/0+$/,'').padEnd(2,'0');
  return `€${groupDigits(whole)}${decimalSeparator()}${decimals}`;
}

/** "iShares Core MSCI World UCITS ETF USD (Acc)" is too long for a row: the legal part is dropped. */
export const shortInstrumentName=(name:string)=>(name.replace(/\s+UCITS\b.*$/i,'').trim()||name).slice(0,80);

/** What a quantity is worth at a price, both decimal strings, rounded to the cent. */
export function worthCents(quantity:string,priceEur:string):bigint{
  const scaled=(value:string)=>{const [whole='0',fraction='']=value.split('.');return BigInt(whole+fraction.slice(0,QUANTITY_DECIMALS).padEnd(QUANTITY_DECIMALS,'0'))};
  const centUnit=10n**BigInt(QUANTITY_DECIMALS*2-2);
  return (scaled(quantity)*scaled(priceEur)+centUnit/2n)/centUnit;
}

/**
 * Come va il titolo in sé. Il cashback conta come denaro speso, come nelle app di
 * investimento: le sue quote sono un guadagno del bucket, non un rialzo del prezzo.
 */
export function gainOver(valueCents:bigint,costCents:bigint,cashbackCents:bigint){
  const spent=costCents+cashbackCents;
  return {gainCents:valueCents-spent,tenths:gainTenths(valueCents,spent)};
}
export const holdingGain=(holding:Pick<Holding,'valueCents'|'costCents'|'cashbackCents'>)=>holding.valueCents===null?null:gainOver(BigInt(holding.valueCents),BigInt(holding.costCents),BigInt(holding.cashbackCents));
export const totalCashback=(holdings:Pick<Holding,'cashbackCents'>[])=>holdings.reduce((sum,holding)=>sum+BigInt(holding.cashbackCents),0n);

/** Money paid into the bucket against money put into its securities. */
export function investedSummary(holdings:Pick<Holding,'costCents'>[],balanceCents:string){
  const costCents=holdings.reduce((sum,holding)=>sum+BigInt(holding.costCents),0n);
  const left=BigInt(balanceCents)-costCents;
  return {costCents,toInvestCents:left>0n?left:0n,missingCents:left<0n?-left:0n};
}

const rome={timeZone:'Europe/Rome'} as const;
// Una chiave da confrontare (2026-12-23), mai un testo da mostrare.
// eslint-disable-next-line texts/no-hardcoded-text
const dayKey=new Intl.DateTimeFormat('en-CA',{...rome,year:'numeric',month:'2-digit',day:'2-digit'});
const dayLong=dateFormat({...rome,day:'numeric',month:'long'});
const hour=dateFormat({...rome,hour:'2-digit',minute:'2-digit'});
/** After "Prezzi" or "Prezzo": "di oggi alle 10:43", "del 22 dicembre alle 17:35". */
export function formatPriceTime(at:string,now=new Date()):string{
  const date=new Date(at);
  const time=hour.format(date);
  return dayKey.format(date)===dayKey.format(now)?labels.pricedAt.today(time):labels.pricedAt.on(dayLong.format(date),time);
}
export const formatPriceDay=(at:string)=>labels.pricedAt.day(dayLong.format(new Date(at)));
export const latestPrice=(holdings:Pick<Holding,'pricedAt'>[])=>holdings.map(holding=>holding.pricedAt).filter((at):at is string=>at!==null).sort((a,b)=>Date.parse(b)-Date.parse(a))[0]??null;
/** A price well behind the others deserves its own date. */
export const isLate=(at:string|null,latest:string|null)=>at!==null&&latest!==null&&Date.parse(latest)-Date.parse(at)>3*86_400_000;

/** What went wrong, in words, for the calls about securities. */
export function holdingError(code:string|undefined,searching=false):string{
  switch(code){
    case 'INSTRUMENT_NOT_FOUND':return labels.holdingNotFound;
    case 'VALIDATION_ERROR':return searching?labels.holdingIsinInvalid:labels.holdingAmountsInvalid;
    case 'VALUE_IS_MANUAL':return labels.holdingManual;
    case 'HOLDING_EXISTS':return labels.holdingExists;
    case 'HOLDING_CHANGED':return labels.holdingChanged;
    case 'PRICE_UNAVAILABLE':return labels.holdingNoPrice;
    case 'RATE_LIMITED':return labels.rateLimited;
    default:return common.failed;
  }
}
