import { useMemo,useState } from 'react';
import { keepPreviousData,useQuery } from '@tanstack/react-query';
import { ChartNoAxesCombined,Check,ChevronLeft,ChevronRight,Info,X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { formatEuro,formatPercent } from '../lib/money';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import { useMobileLayout } from '../lib/useMobileLayout';
import { formatMonth,monthInText,shortMonth,shortMonthInText } from '../lib/planned';
import { composition,groupings,institutionColors } from '../lib/composition';
import { averageOf,sumFlows,type FlowTotals } from '../lib/flows';
import { useFlowCounting } from '../lib/useFlowCounting';
import { useTrends,useTrendsView,type Measure,type Range } from '../lib/useTrends';
import type { FlowMovement,FlowSide,TrendBucket,TrendMonth } from '../types';
import { FlowRow } from '../components/FlowRow';
import { Money } from '../components/Money';
import { TrendChart,type ChartMonth } from '../components/TrendChart';
import { common } from '../i18n/common';
import { flows as f } from '../i18n/flows';
import { labels } from '../i18n/labels';
import { trends as t } from '../i18n/trends';

const ranges:Range[]=['6','12','all'];
const measures:Measure[]=['worth','income','expense','saved'];
/** Quanti movimenti stanno sotto il grafico prima dell'elenco completo. */
const PREVIEW=6;

const toneOf=(value:bigint)=>value>0n?'pos':value<0n?'neg':'mu';
const monthYear=(month:string)=>`${shortMonth(month)} ${month.slice(0,4)}`;
const signedPercent=(value:number)=>`${value>=0?'+':'−'}${formatPercent(Math.abs(value))}`;
/** Crescita su quanto c'era prima; senza nulla prima non c'è confronto. */
function growth(before:bigint,now:bigint){
  return before>0n?signedPercent(Number((now-before)*1000n/before)/10):null;
}
const totalOf=(month:TrendMonth|undefined,counts:(bucket:TrendBucket)=>boolean)=>(month?.buckets??[]).reduce((sum,bucket)=>counts(bucket)?sum+BigInt(bucket.balanceCents):sum,0n);

type View=ReturnType<typeof useTrendsView>;
type Data=ReturnType<typeof useTrends>;
type FlowMeasure=Exclude<Measure,'worth'>;
/** Le uscite si mostrano come soldi andati via: con il meno, in rosso. */
const shownFlow=(measure:FlowMeasure,totals:FlowTotals)=>measure==='expense'?-totals.expense:totals[measure];
const flowTone=(measure:FlowMeasure,shown:bigint)=>measure==='expense'&&shown===0n?'neg':toneOf(shown);

export function Trends(){
  const mobile=useMobileLayout();
  const view=useTrendsView();
  const data=useTrends(view.range,view.month);
  const {measure}=view;
  const header=<header className={mobile?'screen-head':'desk-head'}><h1>{common.trends}</h1><div className="pills mono-pills trends-range" role="group" aria-label={t.period}>{ranges.map(item=><button key={item} type="button" aria-pressed={view.range===item} onClick={()=>view.setRange(item)}>{t.ranges[item]}</button>)}</div></header>;
  if(data.isLoading)return <div className="screen trends">{header}<div className="skeleton card"/></div>;
  if(data.isError)return <div className="screen trends">{header}<div className="empty"><h3>{t.loadFailed}</h3><p>{common.checkConnection}</p><button type="button" className="btn sm" onClick={data.retry}>{common.retry}</button></div></div>;
  // Senza movimenti il server manda comunque dieci anni di mesi a zero.
  if(!data.flows.size&&data.months.every(month=>month.buckets.every(bucket=>BigInt(bucket.balanceCents)===0n)))return <div className="screen trends">{header}<div className="empty"><span className="empty-icon"><ChartNoAxesCombined/></span><h3>{t.none}</h3><p>{t.noneHint}</p></div></div>;
  return <div className="screen trends">
    {header}
    <div className="pills trends-measures" role="group" aria-label={t.measure}>{measures.map(item=><button key={item} type="button" aria-pressed={measure===item} onClick={()=>view.setMeasure(item)}>{t.measures[item]}</button>)}</div>
    {measure==='worth'?<Worth view={view} data={data}/>:<Flow view={view} data={data} measure={measure}/>}
  </div>;
}

/** La riga sopra la cifra: cos'è, oppure il mese scelto con le frecce e il ritorno. */
function FigureHead({view,data,title}:{view:View;data:Data;title:string}){
  const {months,selected,start,last}=data;
  if(selected===null)return <div className="trend-head"><span className="cap">{title}</span></div>;
  return <div className="trend-head">
    <div className="trend-month">
      <button type="button" className="round" onClick={()=>view.setMonth(months[selected-1]!.month)} disabled={selected===start} aria-label={t.previousMonth}><ChevronLeft aria-hidden="true"/></button>
      <span aria-live="polite">{monthYear(months[selected]!.month)}</span>
      <button type="button" className="round" onClick={()=>view.setMonth(months[selected+1]!.month)} disabled={selected===last} aria-label={t.nextMonth}><ChevronRight aria-hidden="true"/></button>
    </div>
    <button type="button" className="trend-whole" onClick={()=>view.setMonth(null)}><span>{t.wholePeriod}<X aria-hidden="true"/></span></button>
  </div>;
}

/** I milioni vogliono cifre più piccole sul telefono. */
const sizeOf=(text:string)=>text.length>13?' long':'';

type Box={label:string;value:string;tone?:string;extra?:string|null};
function Boxes({items}:{items:Box[]}){
  return <div className="grid-2">{items.map(({label,value,tone,extra})=><div key={label} className="tile trend-box"><div className="cap"><span>{label}</span>{extra&&<span>{extra}</span>}</div><div className={`mono ${tone??''}${sizeOf(value)}`}>{value}</div></div>)}</div>;
}

/* ---------- Patrimonio ---------- */
function Worth({view,data}:{view:View;data:Data}){
  const {hidden}=useAmountPrivacy();
  const {months,start,last,selected}=data;
  const {withExcluded}=view;
  const counts=(bucket:TrendBucket)=>withExcluded||bucket.includeInTotal;
  const active=selected??last;
  const at=(index:number)=>index<0?0n:totalOf(months[index],counts);
  const now=at(active);
  // Da dove parte il periodo: la fine del mese prima, o zero se lo storico comincia al suo interno.
  const beforePeriod=at(start-1);
  const beforeMonth=at(active-1);
  const excludedCents=totalOf(months[active],bucket=>!bucket.includeInTotal);
  const hasExcluded=months.some(month=>month.buckets.some(bucket=>!bucket.includeInTotal));
  const chart:ChartMonth[]=months.slice(start).map(month=>({month:month.month,value:totalOf(month,counts)}));
  const previous=months[active-1];
  const signed=(value:bigint)=>formatEuro(value,hidden,{sign:true});
  return <div className="trends-body">
    <div className="trends-column">
      <section className="tile" aria-label={t.worthNow}>
        <FigureHead view={view} data={data} title={t.worthNow}/>
        <div className="trend-figure-row"><Money className={`mono trend-total${sizeOf(formatEuro(now))}`} cents={now} hidden={hidden}/>
          {hasExcluded&&<button type="button" className="tick-toggle" aria-pressed={withExcluded} onClick={()=>view.setWithExcluded(!withExcluded)}><i><Check aria-hidden="true"/></i>{t.withExcluded}</button>}
        </div>
        {hasExcluded&&<p className="trend-note">{excludedCents>0n&&(withExcluded?t.ofWhichExcluded:t.withoutExcluded)(formatEuro(excludedCents,hidden))}</p>}
        <TrendChart key={chart.length} kind="line" months={chart} selected={selected===null?null:months[selected]!.month} onSelect={view.setMonth} hidden={hidden} format={value=>formatEuro(value,hidden)}/>
      </section>
      <Boxes items={[
        {label:previous?t.versus(shortMonthInText(previous.month)):t.firstMonth,value:signed(now-beforeMonth),tone:toneOf(now-beforeMonth),extra:growth(beforeMonth,now)},
        {label:t.months(active-start+1),value:signed(now-beforePeriod),tone:toneOf(now-beforePeriod),extra:growth(beforePeriod,now)},
      ]}/>
    </div>
    <div className="trends-column"><Composition view={view} data={data}/></div>
  </div>;
}

function Composition({view,data}:{view:View;data:Data}){
  const {hidden}=useAmountPrivacy();
  const {grouping,withExcluded}=view;
  const {months,selected,from,to}=data;
  // Gli istituti di tutti i mesi, bucket eliminati compresi, così un colore non cambia con il mese mostrato.
  const colors=useMemo(()=>institutionColors(months.flatMap(month=>month.buckets)),[months]);
  const end=months[to]!;
  const before=months[from-1];
  // Un bucket svuotato ed eliminato nel frattempo non c'è più, ma i suoi soldi hanno lasciato il totale: resta a zero.
  const here=new Set(end.buckets.map(bucket=>bucket.id));
  const gone=(before?.buckets??[]).filter(bucket=>!here.has(bucket.id)).map(bucket=>({...bucket,archived:true,balanceCents:'0'}));
  const all=[...end.buckets,...gone];
  const shown:TrendMonth={...end,buckets:withExcluded?all.map(bucket=>({...bucket,includeInTotal:true})):all};
  const inTotal=new Set(composition({...end,buckets:all},undefined,grouping,colors).map(item=>item.key));
  const deleted=new Set(all.filter(bucket=>bucket.archived).map(bucket=>bucket.id));
  // Mai in memoria: contiene nomi di gruppi, che seguono la lingua.
  const parts=composition(shown,before,grouping,colors)
    .map(({delta,...item})=>({...item,change:delta??item.balance,tag:!inTotal.has(item.key)?t.excluded:deleted.has(item.key)?t.deleted:null}))
    .filter(item=>item.balance!==0n||item.change!==0n);
  return <section className="tile" aria-label={t.composition}>
    <div className="cap trend-title">{selected===null?t.breakdownPeriod:t.breakdownMonth}</div>
    <div className="pills mono-pills inner" role="group" aria-label={t.groupBy}>{groupings.map(item=><button key={item} type="button" aria-pressed={grouping===item} onClick={()=>view.setGrouping(item)}>{labels.grouping[item]}</button>)}</div>
    <div className="stack-bar" aria-hidden="true">{parts.filter(item=>item.share>0).map(item=><span key={item.key} style={{flex:item.share,background:item.color}} title={`${item.name}: ${formatPercent(item.share)}`}/>)}</div>
    <div className="part-rows">{parts.map(item=><div key={item.key} className="part-row">
      <i className="dot" style={{background:item.color}}/>
      <span className="part-name"><span>{item.name}</span>{item.tag&&<em>{item.tag}</em>}</span>
      <span className="mono mu">{formatPercent(item.share)}</span>
      <span className="mono part-balance">{formatEuro(item.balance,hidden)}</span>
      <span className={`mono part-change ${toneOf(item.change)}`}>{formatEuro(item.change,hidden,{sign:true})}</span>
    </div>)}</div>
    {!parts.length&&<p className="trend-note">{t.emptyBreakdown}</p>}
    {grouping==='institution'&&colors.size===0&&<p className="trend-note">{t.noInstitutions}</p>}
  </section>;
}

/* ---------- Entrate, uscite, messi da parte ---------- */
function Flow({view,data,measure}:{view:View;data:Data;measure:FlowMeasure}){
  const {hidden}=useAmountPrivacy();
  const [open,setOpen]=useState(false);
  const {months,flows,start,selected,from,to}=data;
  const flowAt=(index:number)=>sumFlows([flows.get(months[index]?.month??'')]);
  const visible=months.slice(start);
  const period=sumFlows(visible.map(month=>flows.get(month.month)));
  const totals=selected===null?period:flowAt(selected);
  const shown=shownFlow(measure,totals);
  const signed=(value:bigint)=>formatEuro(value,hidden,{sign:true});
  const byMonth=visible.map(month=>({month:month.month,value:sumFlows([flows.get(month.month)])[measure]}));
  const average=averageOf(period[measure],visible.length);
  const highest=byMonth.reduce((top,month)=>month.value>top.value?month:top);
  const title=t.over[measure](data.period);
  const averageShown=measure==='expense'?-average:average;
  const boxes:Box[]=[{label:t.monthlyAverage,value:signed(averageShown),tone:flowTone(measure,averageShown)}];
  if(selected===null)boxes.push({label:t.highestMonth,value:byMonth.every(month=>month.value===0n)?t.noMonth:monthYear(highest.month)});
  else if(selected===0)boxes.push({label:t.previousMonth,value:t.noMonth,tone:'mu'});
  else{
    const difference=totals[measure]-flowAt(selected-1)[measure];
    const month=monthInText(months[selected-1]!.month);
    // Più uscite non sono una buona notizia.
    boxes.push({label:difference>0n?t.more(month):difference<0n?t.less(month):t.same(month),value:formatEuro(difference<0n?-difference:difference,hidden),tone:difference===0n?'':(difference>0n)===(measure!=='expense')?'pos':'neg'});
  }
  return <div className="trends-body">
    <div className="trends-column">
      <section className="tile" aria-label={title}>
        <FigureHead view={view} data={data} title={title}/>
        <div className="trend-figure-row"><span className="trend-figure-info"><Money className={`mono trend-total ${flowTone(measure,shown)}${sizeOf(signed(shown))}`} cents={shown} hidden={hidden} sign/>
          {measure==='saved'&&<button type="button" className={`round${open?'':' mu'}`} aria-expanded={open} aria-label={t.howItAddsUp} onClick={()=>setOpen(value=>!value)}><Info aria-hidden="true"/></button>}</span>
        </div>
        {measure==='saved'&&open&&<div className="trend-sum">
          <div><span>{t.measures.income}</span><span className="mono pos">{signed(totals.income)}</span></div>
          <div><span>{t.measures.expense}</span><span className="mono neg">{signed(-totals.expense)}</span></div>
          {totals.outside>0n&&<p>{t.wentToExcluded(formatEuro(totals.outside,hidden))}</p>}
        </div>}
        <TrendChart key={`${measure==='saved'}${byMonth.length}`} kind="bars" months={byMonth} selected={selected===null?null:months[selected]!.month} onSelect={view.setMonth} average={average} hidden={hidden}
          format={value=>signed(measure==='expense'?-value:value)} tone={value=>(measure==='expense'?value>=0n:value<0n)?'neg':'pos'}/>
      </section>
      <Boxes items={boxes}/>
    </div>
    <div className="trends-column">{measure==='saved'
      ?<section className="tile list-tile" aria-label={t.monthByMonth}>
        <div className="cap trend-title">{t.monthByMonth}</div>
        {[...byMonth].reverse().map(({month,value})=>{const on=selected!==null&&months[selected]!.month===month;return <button type="button" key={month} className={`month-row${selected===null||on?'':' dim'}`} aria-pressed={on} onClick={()=>view.setMonth(on?null:month)}><span>{formatMonth(month)}</span><span className={`mono ${toneOf(value)}`}>{signed(value)}</span></button>})}
      </section>
      :<Singles key={measure} view={view} side={measure} from={months[from]!.month} to={months[to]!.month} totals={totals}/>}</div>
  </div>;
}

/** Gli ultimi movimenti di un lato, con la via per vederli tutti e per quelli non contati. */
function Singles({view,side,from,to,totals}:{view:View;side:FlowSide;from:string;to:string;totals:FlowTotals}){
  const {hidden}=useAmountPrivacy();
  const counting=useFlowCounting();
  const {data,isError,refetch}=useQuery({
    queryKey:['trends','movements',side,from,to,'preview'],placeholderData:keepPreviousData,
    queryFn:({signal})=>api<{movements:FlowMovement[];hasMore:boolean}>(`/trends/movements?${new URLSearchParams({side,from,to,show:'counted',limit:String(PREVIEW)})}`,{signal}),
  });
  const spare=totals.uncounted[side];
  return <section className="tile list-tile" aria-label={f.singles[side]}>
    <div className="trend-head"><span className="cap">{f.singles[side]}</span>{(Boolean(data?.movements.length)||spare.count>0)&&<Link className="text-btn" to={view.listAddress(side)}>{f.seeAll}<ChevronRight aria-hidden="true"/></Link>}</div>
    {data?data.movements.map(movement=><FlowRow key={movement.id} movement={movement} onOpen={counting.open}/>)
      :isError?<div className="flow-none"><p>{f.loadFailed}</p><button type="button" className="btn outline sm" onClick={()=>void refetch()}>{common.retry}</button></div>:<div className="skeleton flow-loading"/>}
    {data?.movements.length===0&&<p className="flow-none">{f.none[side]}</p>}
    {spare.count>0&&<Link className="month-row small" to={view.listAddress(side,true)}>{f.uncounted(spare.count,formatEuro(spare.cents,hidden,{sign:true}))}<ChevronRight aria-hidden="true"/></Link>}
    {counting.element}
  </section>;
}
