import { HIDDEN_SHORT } from './money';
import { numberFormat } from './language';

/** Solo geometria del grafico: le cifre per intero restano in centesimi altrove. */
export type ChartScale={low:number;high:number;ticks:number[];/** Distanza dall'alto, in percentuale dell'altezza. */top:(cents:number)=>number};

const MIN_STEP=100;
/** Il primo tra 1, 2, 5, 10, 20, 50… euro che copre l'intervallo in tre passi al massimo. */
function niceStep(range:number){
  const wanted=Math.max(range/3,MIN_STEP);
  const power=10**Math.floor(Math.log10(wanted));
  return [1,2,5,10].map(factor=>factor*power).find(step=>step>=wanted*(1-1e-9))!;
}

/** `fromZero` per le barre, la cui lunghezza è l'importo; a una linea basta lo spazio intorno ai suoi valori. */
export function chartScale(values:number[],fromZero:boolean):ChartScale{
  const max=Math.max(...values);
  const min=Math.min(...values);
  const step=niceStep(fromZero?Math.max(0,max)-Math.min(0,min):max-min);
  const low=fromZero?Math.min(0,min):Math.min(min,Math.max(0,Math.floor((min-step*0.4)/step)*step));
  const high=Math.max(fromZero?0:max,max,low+1);
  const ticks:number[]=[];
  for(let tick=Math.ceil(low/step)*step;tick<=high;tick+=step)ticks.push(tick);
  return {low,high,ticks,top:cents=>(high-cents)/(high-low)*100};
}

const oneDecimal=numberFormat({maximumFractionDigits:1});
const units:[number,string][]=[[100_000_000,'M'],[100_000,'k']];
/** «850», «2,3k», «1,2M»: ciò che sta sopra una barra o accanto all'asse. */
export function shortEuro(cents:number|bigint,hidden=false):string{
  if(hidden)return HIDDEN_SHORT;
  const value=Math.abs(Number(cents));
  const [size,unit]=units.find(([least])=>value>=least)??[100,''];
  const text=unit?oneDecimal.format(value/size):String(Math.round(value/size));
  return `${Number(cents)<0&&text!=='0'?'−':''}${text}${unit}`;
}

/** Quali mesi hanno il nome sotto un grafico troppo fitto per scriverli tutti. */
export function namedMonths(months:string[]):boolean[]{
  const count=months.length;
  return months.map(month=>{
    const [year,number]=month.split('-').map(Number) as [number,number];
    if(count<=24)return number%6===1;
    return number===1&&(count<=60||year%2===0);
  });
}
