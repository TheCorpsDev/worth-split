import { useState,type ReactNode } from 'react';
import { ChevronRight,Info,RefreshCw,TrendingUp } from 'lucide-react';
import { Link } from 'react-router-dom';
import { chartPoints,formatGain,formatValueDay,followsPrices,gainTone,invitesMarketValue,marketValuePath,marketView,roundedEuroCents } from '../lib/marketValue';
import { formatEuro,formatEuroCompact } from '../lib/money';
import { todayIso } from '../lib/updateReminder';
import type { Bucket,Valuation } from '../types';
import { Modal } from './Modal';
import { Money } from './Money';
import { paidInNotes } from '../i18n/paidInNotes';
import { common } from '../i18n/common';
import { market as t } from '../i18n/market';

/** Bar in the bucket's colour, as on the other Home tiles, and a line with the value; the sign marks a value that follows the exchange by itself. */
export function MarketTileLine({bucket,hidden}:{bucket:Bucket;hidden:boolean}){
  const view=marketView(bucket);
  if(!view)return null;
  return <div className="bucket-commit"><span className="bucket-bar" aria-hidden="true">{BigInt(bucket.balanceCents)>0n&&<span style={{flex:1,background:bucket.color}}/>}</span><span className="mono market-line">{followsPrices(bucket)&&<RefreshCw className="market-auto mu" role="img" aria-label={t.autoUpdated}/>}<span className="mu market-now"><span className="market-word">{t.worthWord}</span><span>{formatEuroCompact(roundedEuroCents(view.valueCents),hidden)}</span></span>{view.gainTenths!==null&&<strong className={gainTone(view.gainCents)}>{formatGain(view.gainTenths)}</strong>}</span></div>;
}

/**
 * On the coloured header of a bucket: the value today, or an invitation to follow
 * it where it makes sense. One low line, so on phones the keypad stays in reach.
 */
export function MarketValueLink({bucket,hidden}:{bucket:Bucket;hidden:boolean}){
  const view=marketView(bucket);
  if(!view&&!bucket.valueTracking&&!invitesMarketValue(bucket))return null;
  return <Link className="mono market-link" to={marketValuePath(bucket.id)}>
    <TrendingUp className="i16" aria-hidden="true"/>
    {view?<><span>{t.worth(formatEuro(view.valueCents,hidden))}</span>{view.gainTenths!==null&&<> <span>{formatGain(view.gainTenths)}</span></>}</>:<span>{bucket.valueTracking==='automatic'?t.addSecurities:common.worthToday}</span>}
    <ChevronRight className="i16" aria-hidden="true"/>
  </Link>;
}

/** On the value page, by hand or automatic: the current figure in full, with the gain and the money paid in. */
export function ValueTotal({bucket,hidden,cashbackCents=0n}:{bucket:Bucket;hidden:boolean;/** Part of the gain that the rows of the securities leave out. */cashbackCents?:bigint}){
  const view=marketView(bucket);
  const today=todayIso();
  const day=view&&view.valuedOn!==today?formatValueDay(view.valuedOn,today):null;
  // By hand the figure is as old as the last time it was typed; with prices the time is written below.
  const title=!view||followsPrices(bucket)?common.marketValue:view.estimated?t.estimate(day):day?t.valueOn(day):common.marketValue;
  return <section className="holdings-total" aria-label={common.marketValue}>
    <h1 className="cap">{title}</h1>
    {view?<><Money className="mono amount" cents={view.valueCents} hidden={hidden}/>
      <span className={`mono holdings-gain ${gainTone(view.gainCents)}`}><span>{formatEuro(view.gainCents,hidden,{sign:true})}</span>{view.gainTenths!==null&&<strong>{formatGain(view.gainTenths)}</strong>}</span>
      {cashbackCents>0n&&<span className="mono mu market-cashback">{t.withCashback(formatEuro(cashbackCents,hidden))}</span>}</>
      :<p className="mu">{t.pricesSoon}</p>}
    <PaidIn bucket={bucket} hidden={hidden}/>
  </section>;
}

/** The money paid in, with what it means one tap away. */
export function PaidIn({bucket,hidden,children}:{bucket:Bucket;hidden:boolean;children?:ReactNode}){
  const [open,setOpen]=useState(false);
  return <><span className="mono mu market-paid">{t.paidIn(formatEuro(bucket.balanceCents,hidden))}{children}<button type="button" className="market-info" onClick={()=>setOpen(true)} aria-label={t.paidInHelp}><Info aria-hidden="true"/></button></span>
    {open&&<Modal title={t.paidInTitle} onClose={()=>setOpen(false)}><div className="stack">
      <p className="market-note">{paidInNotes.paidIn}</p>
      <p className="market-note">{paidInNotes.value}</p>
      <p className="market-note">{t.correctHint}</p>
    </div></Modal>}</>;
}

const WIDTH=320;
const HEIGHT=90;
/** Value against money paid in; the list of values beside it carries the figures. */
export function MarketChart({valuations}:{valuations:Valuation[]}){
  const points=chartPoints(valuations,WIDTH,HEIGHT);
  if(!points.length)return null;
  const line=(key:'value'|'paid')=>points.map(point=>`${point.x.toFixed(1)},${point[key].toFixed(1)}`).join(' ');
  return <figure className="market-chart">
    <svg viewBox={`0 -3 ${WIDTH} ${HEIGHT+6}`} preserveAspectRatio="none" role="img" aria-label={t.chart}>
      <polyline className="paid" points={line('paid')}/>
      <polyline className="value" points={line('value')}/>
    </svg>
    <figcaption><span className="value">{t.value}</span><span className="paid">{t.paid}</span></figcaption>
  </figure>;
}
