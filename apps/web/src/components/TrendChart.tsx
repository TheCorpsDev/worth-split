import type { CSSProperties } from 'react';
import { chartScale,namedMonths,shortEuro } from '../lib/chartScale';
import { useMobileLayout } from '../lib/useMobileLayout';
import { formatMonth,shortMonth } from '../lib/planned';
import { trends as t } from '../i18n/trends';

export type ChartMonth={month:string;value:bigint};
const percent=(value:number)=>`${value.toFixed(2)}%`;

/**
 * I mesi di Andamento: una linea per ciò che c'è, barre per ciò che si è mosso.
 * Ogni mese è un pulsante, e premere quello già scelto torna a tutto il periodo.
 * `format` scrive l'importo per intero, `tone` dà il colore alla barra.
 */
export function TrendChart({kind,months,selected,onSelect,average,hidden,format,tone}:{kind:'line'|'bars';months:ChartMonth[];selected:string|null;onSelect:(month:string|null)=>void;average?:bigint;hidden:boolean;format:(value:bigint)=>string;tone?:(value:bigint)=>'pos'|'neg'}){
  const mobile=useMobileLayout();
  const values=months.map(item=>Number(item.value));
  const scale=chartScale(values,kind==='bars');
  const zero=scale.top(Math.max(0,scale.low));
  const crowded=months.length>12;
  const names=crowded?namedMonths(months.map(item=>item.month)):null;
  // Senza una scelta si scrive la cifra che si cerca per prima: oggi, o il mese più alto.
  const written=selected??months[kind==='line'?months.length-1:values.indexOf(Math.max(...values))]?.month;
  const x=(index:number)=>1000*(index+0.5)/months.length;
  const line=values.map((value,index)=>`${index?'L':'M'}${x(index).toFixed(1)} ${(scale.top(value)*10).toFixed(1)}`).join('');
  return <div className={`trend-chart ${kind}`}>
    <div className="trend-plot" role="group" aria-label={t.monthByMonth}>
      {scale.ticks.map(tick=><span key={tick} className={`trend-tick${tick===0?' zero':''}`} style={{top:percent(scale.top(tick))}} aria-hidden="true"><b>{shortEuro(tick,hidden)}</b></span>)}
      {kind==='line'&&<svg className="trend-line" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
        <path className="area" d={`${line}L${x(months.length-1).toFixed(1)} 1000L${x(0).toFixed(1)} 1000Z`}/>
        <path className="stroke" d={line} vectorEffect="non-scaling-stroke"/>
      </svg>}
      <div className={`trend-columns${crowded?' crowded':''}`}>{months.map(({month,value},index)=>{
        const at=scale.top(values[index]!);
        const height=Math.max(Math.abs(at-zero),1.5);
        const on=selected===month;
        return <button type="button" key={month} className={`${selected===null||on?'':'dim '}${month===written?'written':''}`} aria-pressed={on} aria-label={`${formatMonth(month)}: ${format(value)}`} onClick={()=>onSelect(on?null:month)}>
          {kind==='line'
            ?<span className="trend-point" style={{top:percent(at)}}/>
            :<span className={`trend-bar ${tone?.(value)??'pos'}${value<0n?' below':''}`} style={{top:percent(value===0n?zero-height:Math.min(at,zero)),height:percent(height)}}/>}
          <span className="trend-figure mono" style={{'--at':((index+0.5)/months.length).toFixed(4),top:`calc(${percent(kind==='line'?at:scale.top(Math.max(values[index]!,0)))} - ${kind==='line'?26:20}px)`} as CSSProperties}><span className="short">{shortEuro(value,hidden)}</span><span className="full">{format(value)}</span></span>
        </button>;
      })}</div>
      {average!==undefined&&<span className="trend-average" style={{top:`calc(${percent(scale.top(Number(average)))} - 1px)`}} aria-hidden="true"/>}
    </div>
    <div className={`trend-names mono${crowded?' crowded':''}`} aria-hidden="true">{months.map(({month},index)=><span key={month} className={selected===month?'on':undefined}>{names?names[index]&&`${shortMonth(month)} ${month.slice(2,4)}`:mobile?shortMonth(month).charAt(0):shortMonth(month)}</span>)}</div>
    {average!==undefined&&<div className="trend-legend"><i aria-hidden="true"/>{t.averageLine}</div>}
  </div>;
}
