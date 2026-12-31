import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { MonthlyFlow,TrendBucket,TrendMonth } from '../types';
import { trends as t } from '../i18n/trends';
import { api } from './api';
import type { Grouping } from './composition';
import { asMonth,monthYearInText } from './planned';

export type Measure='worth'|'income'|'expense'|'saved';
export type Range='6'|'12'|'all';
// Come si leggono nell'indirizzo: ciò che manca è il valore di partenza.
const measureNames:Record<Measure,string>={worth:'patrimonio',income:'entrate',expense:'uscite',saved:'da-parte'};
const rangeNames:Record<Range,string>={'6':'6','12':'12',all:'tutto'};
const groupingNames:Record<Grouping,string>={bucket:'bucket',institution:'istituto',type:'tipo'};
const named=<Key extends string>(names:Record<Key,string>,value:string|null,start:NoInfer<Key>):Key=>(Object.keys(names) as Key[]).find(key=>names[key]===value)??start;

/** Dieci anni: il server manda un mese in più, così la variazione su tutti ha un punto di partenza. */
const MAX_MONTHS=120;
const noMonths:TrendMonth[]=[];
const noFlows:MonthlyFlow[]=[];

/** Cosa mostra Andamento. Sta nell'indirizzo: l'elenco dei movimenti usa lo stesso periodo e tornando indietro lo si ritrova. */
export function useTrendsView(){
  const [params,setParams]=useSearchParams();
  const set=(name:string,value:string|null)=>setParams(current=>{
    const next=new URLSearchParams(current);
    if(value===null)next.delete(name);else next.set(name,value);
    return next;
  },{replace:true});
  return {
    measure:named(measureNames,params.get('misura'),'worth'),setMeasure:(value:Measure)=>set('misura',value==='worth'?null:measureNames[value]),
    range:named(rangeNames,params.get('periodo'),'12'),setRange:(value:Range)=>set('periodo',value==='12'?null:rangeNames[value]),
    month:asMonth(params.get('mese')),setMonth:(value:string|null)=>set('mese',value),
    grouping:named(groupingNames,params.get('gruppo'),'bucket'),setGrouping:(value:Grouping)=>set('gruppo',value==='bucket'?null:groupingNames[value]),
    onlyUncounted:params.get('contati')==='no',setOnlyUncounted:(value:boolean)=>set('contati',value?'no':null),
    /** Stesso periodo e stesso mese, per l'elenco di un lato. */
    listAddress:(side:'income'|'expense',onlyUncounted=false)=>{
      const next=new URLSearchParams(params);
      if(onlyUncounted)next.set('contati','no');
      return `/andamento/${measureNames[side]}?${next}`;
    },
  };
}

/** Ogni bucket di Andamento una volta sola, con il saldo di oggi: prima quelli che ci sono, poi gli eliminati. */
function bucketsOf(months:TrendMonth[]):TrendBucket[]{
  const buckets=new Map((months.at(-1)?.buckets??[]).map(bucket=>[bucket.id,bucket]));
  for(const month of [...months].reverse())for(const bucket of month.buckets)if(!buckets.has(bucket.id))buckets.set(bucket.id,{...bucket,balanceCents:'0'});
  return [...buckets.values()];
}

/** I mesi del periodo, con quello scelto al suo interno. Patrimonio ed entrate e uscite si chiedono a parte: alla Home serve solo il primo. */
export function useTrends(range:Range,month:string){
  const worth=useQuery({queryKey:['trends'],queryFn:({signal})=>api<{months:TrendMonth[]}>('/trends',{signal})});
  const money=useQuery({queryKey:['trends','flows'],queryFn:({signal})=>api<{months:MonthlyFlow[]}>('/trends/flows',{signal})});
  const months=worth.data?.months??noMonths;
  const flowMonths=money.data?.months??noFlows;
  const flows=useMemo(()=>new Map(flowMonths.map(flow=>[flow.month,flow])),[flowMonths]);
  const buckets=useMemo(()=>bucketsOf(months),[months]);
  const start=Math.max(0,months.length-(range==='all'?MAX_MONTHS:Number(range)));
  const picked=month?months.findIndex(item=>item.month===month):-1;
  const selected=picked>=start?picked:null;
  const last=months.length-1;
  return {
    months,flows,buckets,start,last,selected,
    /** Primo e ultimo mese a cui si riferiscono le cifre: quello scelto, o tutto il periodo. */
    from:selected??start,to:selected??last,
    period:range==='all'?t.since(months[start]?monthYearInText(months[start].month):''):t.lastMonths(Number(range)),
    isLoading:worth.isLoading||money.isLoading,
    isError:!worth.data&&worth.isError||!money.data&&money.isError,
    retry:()=>{void worth.refetch();void money.refetch()},
  };
}
