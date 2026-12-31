import type { CSSProperties } from 'react';
import { percent } from '../lib/money';
import type { TrendMonth } from '../types';

/** Con due o tre mesi le barre restano larghe come se fossero cinque, invece di diventare blocchi. */
const FEWEST_SLOTS=5;

/**
 * Il patrimonio mese per mese nella scheda della Home: barre che partono da
 * zero, l'ultima è il mese in corso. È solo un colpo d'occhio, senza cifre:
 * quelle sono in Andamento.
 */
export function MonthBars({months,className}:{months:TrendMonth[];className:string}){
  if(months.length<2)return null;
  const highest=months.reduce((most,{totalCents})=>BigInt(totalCents)>BigInt(most)?totalCents:most,'0');
  return <div className={`month-bars ${className}`} style={{'--slots':Math.max(months.length,FEWEST_SLOTS)} as CSSProperties} aria-hidden="true">
    {months.map(({month,totalCents})=><span key={month} style={{height:`${percent(totalCents,highest)}%`}}/>)}
  </div>;
}
