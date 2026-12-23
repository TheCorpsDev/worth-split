import { labels } from '../i18n/labels';
import type { Bucket,Valuation } from '../types';
import { dateFormat,decimalSeparator,groupDigits } from './language';

/** What a bucket is worth now, next to the money paid in (its balance). Amounts stay in integer cents (bigint). */
export type MarketView={
  valueCents:bigint;
  /** Value minus money paid in: negative is a loss. */
  gainCents:bigint;
  /** Gain on the money paid in, in tenths of a percent; null when nothing is paid in. */
  gainTenths:bigint|null;
  /** Money moved after the value was read, so it has been carried over. */
  estimated:boolean;
  valuedOn:string;
};

export function gainTenths(valueCents:bigint,paidCents:bigint):bigint|null{
  if(paidCents<=0n)return null;
  const gain=(valueCents-paidCents)*1000n;
  // Rounded half away from zero, the way a percentage is usually read.
  return (gain+(gain<0n?-paidCents:paidCents)/2n)/paidCents;
}

const positive=(cents:bigint)=>cents>0n?cents:0n;
/** The value comes from the prices of the securities in the bucket instead of being typed by hand. */
export const followsPrices=(bucket:Pick<Bucket,'marketValue'>)=>typeof bucket.marketValue?.investedCents==='string';

/**
 * Money added or taken out after the value was read moves the value by the same
 * amount: a new payment is neither a gain nor a loss. With securities only the
 * money not invested yet counts beside them, so a payment that covers purchases
 * already recorded leaves the value where it is.
 */
export function marketView(bucket:Pick<Bucket,'balanceCents'|'marketValue'>):MarketView|null{
  const last=bucket.marketValue;
  if(!last)return null;
  const paid=BigInt(bucket.balanceCents);
  const before=BigInt(last.balanceCents);
  const invested=followsPrices(bucket)?BigInt(last.investedCents!):null;
  const moved=invested===null?paid-before:positive(paid-invested)-positive(before-invested);
  const carried=BigInt(last.valueCents)+moved;
  const valueCents=positive(carried);
  return {valueCents,gainCents:valueCents-paid,gainTenths:gainTenths(valueCents,paid),estimated:moved!==0n,valuedOn:last.valuedOn};
}

/** "+5,1%", "−3,0%", "0,0%"; "+5.1%" in English. */
export function formatGain(tenths:bigint):string{
  const absolute=tenths<0n?-tenths:tenths;
  return `${tenths>0n?'+':tenths<0n?'−':''}${groupDigits((absolute/10n).toString())}${decimalSeparator()}${absolute%10n}%`;
}

export const marketValuePath=(bucketId:string)=>`/bucket/${bucketId}/valore`;
/** Where a value is typed by hand, apart from the page that shows it. */
export const valueEntryPath=(bucketId:string)=>`${marketValuePath(bucketId)}/aggiorna`;

/** Buckets whose value moves by itself, where following it is worth suggesting. */
export const invitesMarketValue=(bucket:Pick<Bucket,'type'>)=>bucket.type==='investment'||bucket.type==='pension';

export const gainTone=(cents:bigint)=>cents>0n?'pos':cents<0n?'neg':'mu';

/** Whole euros, rounded: only for the narrow tiles. */
export const roundedEuroCents=(cents:bigint)=>(cents+50n)/100n*100n;

const dayFormatter=dateFormat({day:'numeric',month:'long',timeZone:'UTC'});
const dayYearFormatter=dateFormat({day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
/** "oggi", "30 novembre", "30 novembre 2025". */
export function formatValueDay(day:string,today:string):string{
  if(day===today)return labels.today;
  return (day.slice(0,4)===today.slice(0,4)?dayFormatter:dayYearFormatter).format(new Date(`${day}T00:00:00Z`));
}

export type ChartPoint={x:number;value:number;paid:number};
/** Chart geometry in a width×height box: x follows the real dates, both lines share one scale. */
export function chartPoints(valuations:Valuation[],width:number,height:number):ChartPoint[]{
  if(valuations.length<2)return [];
  const rows=[...valuations].sort((a,b)=>a.valuedOn.localeCompare(b.valuedOn)).map(row=>({day:Date.parse(`${row.valuedOn}T00:00:00Z`),value:Number(row.valueCents),paid:Number(row.balanceCents)}));
  const first=rows[0]!.day;
  const days=rows.at(-1)!.day-first;
  const all=rows.flatMap(row=>[row.value,row.paid]);
  const min=Math.min(...all);
  const span=Math.max(...all)-min;
  const y=(amount:number)=>span===0?height/2:height-(amount-min)/span*height;
  return rows.map(row=>({x:(row.day-first)/days*width,value:y(row.value),paid:y(row.paid)}));
}
