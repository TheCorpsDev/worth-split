import { ChevronRight,RefreshCw,TrendingUp } from 'lucide-react';
import { Link } from 'react-router-dom';
import { chartPoints,formatGain,formatValueDay,followsPrices,gainTone,invitesMarketValue,marketValuePath,marketView,roundedEuroCents } from '../lib/marketValue';
import { formatEuro,formatEuroCompact } from '../lib/money';
import { todayIso } from '../lib/updateReminder';
import type { Bucket,Valuation } from '../types';
import { Money } from './Money';

/** Thin line on the Home tile; the sign marks a value that follows the exchange by itself. */
export function MarketTileLine({bucket,hidden}:{bucket:Bucket;hidden:boolean}){
  const view=marketView(bucket);
  if(!view)return null;
  return <span className="market-tile"><span className="mono market-line">{followsPrices(bucket)&&<RefreshCw className="market-auto mu" role="img" aria-label="Si aggiorna da solo"/>}<span className="mu market-now"><span className="market-word">Vale </span><span>{formatEuroCompact(roundedEuroCents(view.valueCents),hidden)}</span></span>{view.gainTenths!==null&&<strong className={gainTone(view.gainCents)}>{formatGain(view.gainTenths)}</strong>}</span></span>;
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

/** On the value page: the current figure in full, with where it comes from. */
export function MarketSummary({bucket,hidden}:{bucket:Bucket;hidden:boolean}){
  const view=marketView(bucket);
  if(!view)return null;
  const day=formatValueDay(view.valuedOn,todayIso());
  return <div className="market-summary">
    <span className="market-main"><span className="cap">{view.estimated?(day==='oggi'?'Stima di oggi':`Stima dal ${day}`):`Valore ${day==='oggi'?'oggi':`del ${day}`}`}</span><Money className="mono market-amount" cents={view.valueCents} hidden={hidden}/></span>
    <span className="market-side">{view.gainTenths!==null&&<strong className={`mono ${gainTone(view.gainCents)}`}>{formatGain(view.gainTenths)}</strong>}<span className={`mono ${gainTone(view.gainCents)}`}>{formatEuro(view.gainCents,hidden,{sign:true})}</span></span>
  </div>;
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
