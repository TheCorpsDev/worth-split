import { useEffect,useRef } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Check,ChevronLeft } from 'lucide-react';
import { api } from '../lib/api';
import { formatEuro } from '../lib/money';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import { formatMonth,monthYearInText } from '../lib/planned';
import { sumFlows,type FlowTotals } from '../lib/flows';
import { useMobileLayout } from '../lib/useMobileLayout';
import { useFlowCounting } from '../lib/useFlowCounting';
import { useTrends,useTrendsView } from '../lib/useTrends';
import type { FlowMovement,FlowSide } from '../types';
import { BackLink } from '../components/BackLink';
import { FlowRow } from '../components/FlowRow';
import { Money } from '../components/Money';
import { HiddenBuckets } from '../components/TrendBuckets';
import { common } from '../i18n/common';
import { flows as f } from '../i18n/flows';
import { history } from '../i18n/history';

const PAGE_SIZE=50;

/** Tutti i movimenti di un lato, mese per mese, nel periodo scelto in Andamento. */
export function FlowList({side}:{side:FlowSide}){
  const {hidden}=useAmountPrivacy();
  const mobile=useMobileLayout();
  const view=useTrendsView();
  const data=useTrends(view.range,view.month);
  const counting=useFlowCounting();
  const {onlyUncounted}=view;
  const {months,flows,selected}=data;
  const [from,to]=[months[data.from]?.month??'',months[data.to]?.month??''];
  const list=useInfiniteQuery({
    queryKey:['trends','movements',side,from,to,onlyUncounted?'uncounted':'all'],enabled:Boolean(from),
    initialPageParam:0,
    queryFn:({pageParam,signal})=>api<{movements:FlowMovement[];hasMore:boolean}>(`/trends/movements?${new URLSearchParams({side,from,to,show:onlyUncounted?'uncounted':'all',limit:String(PAGE_SIZE),offset:String(pageParam)})}`,{signal}),
    getNextPageParam:(lastPage,_pages,offset)=>lastPage.hasMore?offset+lastPage.movements.length:undefined,
  });
  const {hasNextPage,isFetchingNextPage,isFetchNextPageError,fetchNextPage}=list;
  const more=useRef<HTMLDivElement>(null);
  const loaded=list.data?.pages.length??0;
  useEffect(()=>{
    const target=more.current;
    if(!target||!hasNextPage||isFetchingNextPage||isFetchNextPageError)return;
    const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting))void fetchNextPage()},{rootMargin:'240px'});
    observer.observe(target);
    return()=>observer.disconnect();
  },[fetchNextPage,hasNextPage,isFetchingNextPage,isFetchNextPageError,loaded]);

  // I totali vengono dai mesi, non dalle righe: sono giusti anche prima di caricare tutte le pagine.
  const amountOf=(totals:FlowTotals)=>onlyUncounted?totals.uncounted[side].cents:side==='income'?totals.income:-totals.expense;
  const totals=sumFlows(months.slice(data.from,data.to+1).map(month=>flows.get(month.month)));
  const shown=amountOf(totals);
  const movements=list.data?.pages.flatMap(page=>page.movements)??[];
  const groups=new Map<string,FlowMovement[]>();
  for(const movement of movements){
    const month=movement.day.slice(0,7);
    groups.set(month,[...groups.get(month)??[],movement]);
  }
  const period=selected===null?data.period:monthYearInText(months[selected]!.month);
  const spare=totals.uncounted[side].count;
  const tone=onlyUncounted?'mu':side==='expense'&&shown<=0n?'neg':'pos';

  return <div className="screen trends flow-list">
    <header className={mobile?'screen-head':'desk-head'}><div className="head-title"><BackLink to={`/andamento?misura=${side==='income'?'entrate':'uscite'}`} label={common.back}><ChevronLeft aria-hidden="true"/></BackLink><h1>{f.title[side]}</h1></div></header>
    {data.isLoading||list.isLoading?<div className="skeleton card"/>:data.isError||list.isLoadingError?<div className="empty"><h3>{f.loadFailed}</h3><p>{common.checkConnection}</p><button type="button" className="btn sm" onClick={()=>{data.retry();void list.refetch()}}>{common.retry}</button></div>:<>
      <section className="tile">
        <div className="cap">{onlyUncounted?f.uncountedIn(period):period}</div>
        <Money className={`mono trend-total ${tone}`} cents={shown} hidden={hidden} sign/>
        <HiddenBuckets buckets={data.buckets}/>
        {(spare>0||onlyUncounted)&&<button type="button" className="tick-toggle" aria-pressed={onlyUncounted} onClick={()=>view.setOnlyUncounted(!onlyUncounted)}><i><Check aria-hidden="true"/></i>{f.onlyUncounted(spare)}</button>}
      </section>
      {[...groups].map(([month,rows])=><section key={month} className="tile list-tile" aria-label={formatMonth(month)}>
        <div className="flow-month"><h2>{formatMonth(month)}</h2><span className="mono mu">{formatEuro(amountOf(sumFlows([flows.get(month)])),hidden,{sign:true})}</span></div>
        {rows.map(movement=><FlowRow key={movement.id} movement={movement} onOpen={counting.open}/>)}
      </section>)}
      {!movements.length&&<section className="tile"><p className="flow-none">{onlyUncounted?f.noneUncounted:f.none[side]}</p></section>}
      {hasNextPage&&<div className="load-more" ref={more}>{isFetchNextPageError?<button type="button" className="btn outline sm" onClick={()=>void fetchNextPage()}>{history.retryLoading}</button>:history.loading}</div>}
    </>}
    {counting.element}
  </div>;
}
