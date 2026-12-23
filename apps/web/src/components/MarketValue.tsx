import { ChevronRight,TrendingUp } from 'lucide-react';
import { Link } from 'react-router-dom';
import { chartPoints,formatGain,formatValueDay,gainTone,marketValuePath,marketView,roundedEuroCents } from '../lib/marketValue';
import { formatEuro,formatEuroCompact } from '../lib/money';
import { todayIso } from '../lib/updateReminder';
import type { Bucket,Valuation } from '../types';
import { Money } from './Money';

/** Thin line on the Home tile. */
export function MarketTileLine({bucket,hidden}:{bucket:Bucket;hidden:boolean}){
  const view=marketView(bucket);
  if(!view)return null;
  return <span className="market-tile"><span className="mono market-line"><span className="mu"><span className="market-word">Vale </span>{formatEuroCompact(roundedEuroCents(view.valueCents),hidden)}</span>{view.gainTenths!==null&&<strong className={gainTone(view.gainCents)}>{formatGain(view.gainTenths)}</strong>}</span></span>;
}

/** On the bucket page: the value today, or an invitation to follow it where it makes sense. */
export function MarketValueCard({bucket,hidden}:{bucket:Bucket;hidden:boolean}){
  const view=marketView(bucket);
  if(!view)return bucket.type==='investment'||bucket.type==='pension'
    ?<Link className="market-card" to={marketValuePath(bucket.id)}><TrendingUp className="i20" aria-hidden="true"/><strong>Quanto vale oggi?</strong><ChevronRight className="i16 mu" aria-hidden="true"/></Link>
    :null;
  const day=formatValueDay(view.valuedOn,todayIso());
  return <Link className="market-card" to={marketValuePath(bucket.id)}>
    <span className="market-main"><span className="cap">{view.estimated?`Stima, valore ${day==='oggi'?'di oggi':`del ${day}`}`:`Valore ${day==='oggi'?'oggi':`del ${day}`}`}</span><Money className="mono market-amount" cents={view.valueCents} hidden={hidden}/></span>
    <span className="market-side">{view.gainTenths!==null&&<strong className={`mono ${gainTone(view.gainCents)}`}>{formatGain(view.gainTenths)}</strong>}<span className={`mono ${gainTone(view.gainCents)}`}>{formatEuro(view.gainCents,hidden,{sign:true})}</span></span>
    <ChevronRight className="i16 mu" aria-hidden="true"/>
  </Link>;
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
