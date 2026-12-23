import { useState,type ReactNode } from 'react';
import { ChevronRight,Info,RefreshCw,TrendingUp } from 'lucide-react';
import { Link } from 'react-router-dom';
import { chartPoints,formatGain,formatValueDay,followsPrices,gainTone,invitesMarketValue,marketValuePath,marketView,roundedEuroCents } from '../lib/marketValue';
import { formatEuro,formatEuroCompact } from '../lib/money';
import { todayIso } from '../lib/updateReminder';
import type { Bucket,Valuation } from '../types';
import { Modal } from './Modal';
import { Money } from './Money';

/** Bar in the bucket's colour, as on the other Home tiles, and a line with the value; the sign marks a value that follows the exchange by itself. */
export function MarketTileLine({bucket,hidden}:{bucket:Bucket;hidden:boolean}){
  const view=marketView(bucket);
  if(!view)return null;
  return <div className="bucket-commit"><span className="bucket-bar" aria-hidden="true">{BigInt(bucket.balanceCents)>0n&&<span style={{flex:1,background:bucket.color}}/>}</span><span className="mono market-line">{followsPrices(bucket)&&<RefreshCw className="market-auto mu" role="img" aria-label="Si aggiorna da solo"/>}<span className="mu market-now"><span className="market-word">Vale </span><span>{formatEuroCompact(roundedEuroCents(view.valueCents),hidden)}</span></span>{view.gainTenths!==null&&<strong className={gainTone(view.gainCents)}>{formatGain(view.gainTenths)}</strong>}</span></div>;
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
    {view?<><span>Vale {formatEuro(view.valueCents,hidden)}</span>{view.gainTenths!==null&&<> <span>{formatGain(view.gainTenths)}</span></>}</>:<span>{bucket.valueTracking==='automatic'?'Aggiungi i titoli':'Quanto vale oggi?'}</span>}
    <ChevronRight className="i16" aria-hidden="true"/>
  </Link>;
}

/** On the value page, by hand or automatic: the current figure in full, with the gain and the money paid in. */
export function ValueTotal({bucket,hidden}:{bucket:Bucket;hidden:boolean}){
  const view=marketView(bucket);
  const day=view&&formatValueDay(view.valuedOn,todayIso());
  // By hand the figure is as old as the last time it was typed; with prices the time is written below.
  const title=!view||followsPrices(bucket)||(day==='oggi'&&!view.estimated)?'Valore di mercato':view.estimated?(day==='oggi'?'Stima di oggi':`Stima dal ${day}`):`Valore del ${day}`;
  return <section className="holdings-total" aria-label="Valore di mercato">
    <h1 className="cap">{title}</h1>
    {view?<><Money className="mono amount" cents={view.valueCents} hidden={hidden}/>
      <span className={`mono holdings-gain ${gainTone(view.gainCents)}`}><span>{formatEuro(view.gainCents,hidden,{sign:true})}</span>{view.gainTenths!==null&&<strong>{formatGain(view.gainTenths)}</strong>}</span></>
      :<p className="mu">I prezzi arrivano tra poco.</p>}
    <PaidIn bucket={bucket} hidden={hidden}/>
  </section>;
}

/** The money paid in, with what it means one tap away. */
export function PaidIn({bucket,hidden,children}:{bucket:Bucket;hidden:boolean;children?:ReactNode}){
  const [open,setOpen]=useState(false);
  return <><span className="mono mu market-paid">Versato {formatEuro(bucket.balanceCents,hidden)}{children}<button type="button" className="market-info" onClick={()=>setOpen(true)} aria-label="Che cos’è il versato"><Info aria-hidden="true"/></button></span>
    {open&&<Modal title="Versato e valore" onClose={()=>setOpen(false)}><div className="stack">
      <p className="market-note"><strong>Versato</strong> è il saldo del bucket, cioè i soldi che ci hai messo. È quello che conta nel patrimonio.</p>
      <p className="market-note"><strong>Valore</strong> è quanto varrebbe oggi. Serve solo a vedere quanto guadagni o perdi: non cambia il saldo.</p>
      <p className="market-note">Se il saldo comprende già i guadagni, apri il bucket e correggilo con Imposta. Per un nuovo versamento usa invece Aggiungi.</p>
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
    <svg viewBox={`0 -3 ${WIDTH} ${HEIGHT+6}`} preserveAspectRatio="none" role="img" aria-label="Andamento del valore rispetto al versato">
      <polyline className="paid" points={line('paid')}/>
      <polyline className="value" points={line('value')}/>
    </svg>
    <figcaption><span className="value">Valore</span><span className="paid">Versato</span></figcaption>
  </figure>;
}
