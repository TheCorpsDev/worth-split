import { useMemo,useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChartNoAxesCombined } from 'lucide-react';
import { api } from '../lib/api';
import { formatEuro,formatPercent } from '../lib/money';
import { numberFormat } from '../lib/language';
import { labels } from '../i18n/labels';
import { useAmountPrivacy } from '../lib/amountPrivacyContext';
import { useMobileLayout } from '../lib/useMobileLayout';
import { formatMonth,monthYearInText,shortMonth,shortMonthInText } from '../lib/planned';
import { composition as splitMonth,groupings,institutionColors,type Grouping } from '../lib/composition';
import type { TrendMonth } from '../types';
import { Money } from '../components/Money';
import { Facts } from '../components/Facts';
import { common } from '../i18n/common';
import { trends as t } from '../i18n/trends';

type Range='6'|'12'|'all';
const ranges:Range[]=['6','12','all'];
const emptyMonths:TrendMonth[]=[];

function percentChange(from:bigint,to:bigint){
  if(from<=0n)return null;
  return Number((to-from)*1000n/from)/10;
}
const signedPercent=(value:number)=>`${value>=0?'+':'−'}${formatPercent(Math.abs(value))}`;
const thousands=numberFormat({maximumFractionDigits:1});
const compactThousands=(cents:bigint)=>`${thousands.format(Number(cents/100n)/1000)}k`;

export function Trends(){
  const {hidden}=useAmountPrivacy();
  const mobile=useMobileLayout();
  const {data,isLoading}=useQuery({queryKey:['trends'],queryFn:({signal})=>api<{months:TrendMonth[]}>('/trends',{signal})});
  const months=data?.months??emptyMonths;
  const [range,setRange]=useState<Range>('12');
  const [selected,setSelected]=useState('');
  const [grouping,setGrouping]=useState<Grouping>('bucket');
  // The visible window always ends on the latest month: picking a bar only moves the detail,
  // it never hides the months around it.
  const start=Math.max(0,months.length-(range==='all'?months.length:Number(range)));
  const selectedIndex=selected?months.findIndex(month=>month.month===selected):-1;
  const activeIndex=selectedIndex>=start?selectedIndex:months.length-1;
  const active=months[activeIndex];
  const view=useMemo(()=>{
    if(!active)return null;
    const visibleMonths=months.slice(start);
    const periodMonths=months.slice(start,activeIndex+1);
    const previous=activeIndex>0?months[activeIndex-1]:undefined;
    const first=periodMonths[0]!;
    const activeTotal=BigInt(active.totalCents);
    const monthChange=previous?activeTotal-BigInt(previous.totalCents):null;
    const periodChange=activeTotal-BigInt(first.totalCents);
    let best:{month:TrendMonth;change:bigint}|null=null;
    for(let index=Math.max(1,start);index<=activeIndex;index+=1){
      const change=BigInt(months[index]!.totalCents)-BigInt(months[index-1]!.totalCents);
      if(!best||change>best.change)best={month:months[index]!,change};
    }
    const values=visibleMonths.map(month=>BigInt(month.totalCents));
    const max=values.reduce((acc,value)=>value>acc?value:acc,0n);
    const min=values.reduce((acc,value)=>value<acc?value:acc,values[0]??0n);
    // Equal months (or a single one) have no difference to enlarge: the bars start from zero.
    const floor=min>0n&&max>min?min-(max-min)/3n:0n;
    const span=max-floor>0n?max-floor:1n;
    const bars=visibleMonths.map((month,index)=>({month,height:Math.max(3,Number((values[index]!-floor)*1000n/span)/10)}));
    const spanMonths=periodMonths.length;
    return {visibleMonths,previous,monthChange,periodChange,periodPercent:percentChange(BigInt(first.totalCents),activeTotal),best,bars,spanMonths,averageChange:spanMonths>1?periodChange/BigInt(spanMonths-1):null};
  },[active,activeIndex,months,start]);
  // Every active bucket is in the latest month, so the colours hold for all of them.
  const colors=useMemo(()=>institutionColors(months[months.length-1]?.buckets??[]),[months]);
  // Mai in memoria: contiene nomi di gruppi, che seguono la lingua.
  const parts=active?splitMonth(active,months[activeIndex-1],grouping,colors):[];

  const header=<header className={mobile?'screen-head':'desk-head'}><h1>{common.trends}</h1><div className="pills mono-pills" role="group" aria-label={t.period}>{ranges.map(item=><button key={item} type="button" aria-pressed={range===item} onClick={()=>setRange(item)}>{t.ranges[item]}</button>)}</div></header>;
  if(isLoading)return <div className="screen">{header}<div className="skeleton card"/></div>;
  if(!active||!view)return <div className="screen">{header}<div className="empty"><span className="empty-icon"><ChartNoAxesCombined/></span><h3>{t.none}</h3><p>{t.noneHint}</p></div></div>;

  const changeTone=(value:bigint|null)=>value===null?'':value>=0n?'pos':'neg';
  const chip=view.periodPercent!==null&&view.spanMonths>1&&<span className="lime-chip">{signedPercent(view.periodPercent)} {view.spanMonths}m</span>;
  const chart=<>
    <div className="trend-bars" role="group" aria-label={t.chart(monthYearInText(view.visibleMonths[0]!.month),monthYearInText(view.visibleMonths[view.visibleMonths.length-1]!.month))}>
      {view.bars.map(({month,height})=><button type="button" key={month.month} className={`trend-bar${month.month===active.month?' on':''}`} onClick={()=>setSelected(month.month)} aria-label={`${formatMonth(month.month)}: ${formatEuro(month.totalCents,hidden)}`} aria-pressed={month.month===active.month}>
        {!mobile&&<span className="mono trend-bar-value">{hidden?'••':compactThousands(BigInt(month.totalCents))}</span>}
        <span className="trend-bar-fill" style={{height:`${height}%`}}/>
      </button>)}
    </div>
    <div className="trend-labels mono">{view.visibleMonths.map(month=><span key={month.month}>{mobile?shortMonth(month.month).charAt(0):shortMonth(month.month)}</span>)}</div>
  </>;
  const stackBar=<div className={mobile?'stack-bar':'stack-bar comp-stack'} aria-hidden="true">{parts.filter(item=>item.share>0).map(item=><span key={item.key} style={{flex:item.share,background:item.color}} title={`${item.name}: ${formatPercent(item.share)}`}/>)}</div>;
  const composition=<section className={mobile?'tile':'tile s12'} aria-label={t.composition}>
    <div className="comp-head"><span className="cap">{mobile?t.breakdownMonth:t.breakdown}</span><div className="pills mono-pills" role="group" aria-label={t.groupBy}>{groupings.map(item=><button key={item} type="button" aria-pressed={grouping===item} onClick={()=>setGrouping(item)}>{labels.grouping[item]}</button>)}</div></div>
    {stackBar}
    <div className="comp-rows">{parts.map(item=><div key={item.key} className="comp-row">
      <span className="comp-name"><i className="dot" style={{background:item.color}}/>{item.name}</span>
      {!mobile&&<span className="comp-bar" aria-hidden="true"><span style={{width:`${item.share}%`,background:item.color}}/></span>}
      <span className="mono mu comp-share">{formatPercent(item.share)}</span>
      {!mobile&&<span className="mono comp-value">{formatEuro(item.balance,hidden)}</span>}
      <span className={`mono comp-delta ${changeTone(item.delta)}`}>{item.delta===null?'—':formatEuro(item.delta,hidden,{sign:true})}</span>
    </div>)}</div>
    {grouping==='institution'&&colors.size===0&&<p className="comp-note">{t.noInstitutions}</p>}
  </section>;
  const prevLabel=view.previous?t.versus(shortMonthInText(view.previous.month)):t.versusPrevious;

  if(mobile)return <div className="screen trends">
    {header}
    <section className="tile">
      <div className="row-between top"><div><div className="cap">{formatMonth(active.month)}</div><Money className="mono trend-total" cents={active.totalCents} hidden={hidden}/></div>{chip}</div>
      {chart}
    </section>
    <div className="grid-2">
      <div className="tile"><div className="cap">{prevLabel}</div><div className={`mono trend-delta ${changeTone(view.monthChange)}`}>{view.monthChange===null?t.firstMonth:formatEuro(view.monthChange,hidden,{sign:true})}</div></div>
      <div className="tile"><div className="cap">{t.months(view.spanMonths)}</div><div className={`mono trend-delta ${changeTone(view.periodChange)}`}>{formatEuro(view.periodChange,hidden,{sign:true})}</div></div>
    </div>
    {composition}
  </div>;

  return <div className="screen trends trends-desktop">
    {header}
    <div className="bento">
      <section className="tile s8 trend-chart">
        <div className="row-between top"><div><div className="cap"><Facts items={[t.netWorth,monthYearInText(active.month)]}/></div><Money className="mono trend-total big" cents={active.totalCents} hidden={hidden}/></div>{view.periodPercent!==null&&view.spanMonths>1&&<span className="lime-chip">{t.changeInMonths(signedPercent(view.periodPercent),view.spanMonths)}</span>}</div>
        {chart}
      </section>
      <div className="s4 trend-side">
        <div className="hero-tile"><div className="cap">{prevLabel}</div><div className="mono trend-side-amount">{view.monthChange===null?t.firstMonth:formatEuro(view.monthChange,hidden,{sign:true})}</div>{view.previous&&view.monthChange!==null&&<div className="mono trend-side-sub">{(()=>{const value=percentChange(BigInt(view.previous.totalCents),BigInt(active.totalCents));return value===null?'':signedPercent(value)})()}</div>}</div>
        <div className="tile"><div className="cap">{t.inMonths(view.spanMonths)}</div><div className={`mono trend-side-amount ${changeTone(view.periodChange)}`}>{formatEuro(view.periodChange,hidden,{sign:true})}</div>{view.averageChange!==null&&<div className="mono trend-side-sub mu">{t.average(formatEuro(view.averageChange,hidden,{sign:true}))}</div>}</div>
        <div className="tile"><div className="cap">{t.best}</div>{view.best?<><div className="trend-best">{formatMonth(view.best.month.month)}</div><div className="mono trend-side-sub mu">{formatEuro(view.best.change,hidden,{sign:true})}</div></>:<div className="trend-best">—</div>}</div>
      </div>
      {composition}
    </div>
  </div>;
}
