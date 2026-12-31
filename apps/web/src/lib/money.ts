import { errors } from '../i18n/errors';
import { decimalSeparator,groupDigits,groupSeparator,numberFormat } from './language';

const euroFormatter=numberFormat({style:'currency',currency:'EUR'});

export function formatMoney(cents:string, hidden=false):string {
  if (hidden) return HIDDEN_AMOUNT;
  return euroFormatter.format(Number(BigInt(cents))/100);
}

/*
 * Un importo mentre si scrive è un testo con le sole cifre e al massimo una
 * virgola ("1250,5"), uguale nelle due lingue: così un cambio di lingua a metà
 * non può cambiarne il valore. `shownDecimal` lo mostra con il separatore giusto,
 * `sanitizeDecimalInput` lo rilegge da ciò che c'è nel campo.
 */
export function eurosToCents(value:string):string {
  const normalized=value.trim().replace(/\s/g,'').replace(',','.');
  if(!/^\d+(\.\d{0,2})?$/.test(normalized)) throw new Error(errors.invalidAmount);
  const [whole,fraction='']=normalized.split('.'); return (BigInt(whole!)*100n+BigInt(fraction.padEnd(2,'0'))).toString();
}
export function centsToInput(value:string):string {
  const cents=BigInt(value);
  const sign=cents<0n?'-':'';
  const absolute=cents<0n?-cents:cents;
  const whole=absolute/100n;
  const fraction=(absolute%100n).toString().padStart(2,'0');
  return fraction==='00'?`${sign}${whole}`:`${sign}${whole},${fraction}`;
}
/** Il testo di un campo numerico, con il separatore decimale della lingua. */
export const shownDecimal=(value:string)=>value.replace(',',decimalSeparator());

const groupedBy=(separator:string)=>new RegExp(`^[1-9]\\d{0,2}(?:\\${separator}\\d{3})+$`);
/**
 * Cifre e al massimo una virgola, da un testo scritto o incollato. Punto e virgola
 * valgono entrambi come decimale, perché il tasto dipende dal telefono e non
 * dall'app. Sono migliaia solo quando non c'è dubbio: se ci sono tutti e due, con
 * l'ultimo che fa da decimale ("1.250,50", "1,250.50"), o se lo stesso si ripete
 * ("1.250.000").
 */
export function readDecimal(raw:string):string {
  const text=raw.replace(/[^\d.,]/g,'');
  const last=Math.max(text.lastIndexOf('.'),text.lastIndexOf(','));
  if(last<0)return text;
  const decimal=text[last]!;
  const whole=text.slice(0,last);
  const other=decimal===','?'.':',';
  if(last<text.length-1&&groupedBy(other).test(whole))return `${whole.replaceAll(other,'')},${text.slice(last+1)}`;
  if(whole.includes(decimal)&&groupedBy(decimal).test(text))return text.replaceAll(decimal,'');
  const first=text.search(/[.,]/);
  return `${text.slice(0,first)},${text.slice(first+1).replace(/[.,]/g,'')}`;
}
/**
 * Un importo ha al massimo due decimali: "1.250" in italiano e "1,250" in inglese,
 * che solo incollando arrivano fin qui, sono milleduecentocinquanta. Con il
 * separatore decimale della lingua invece è la terza cifra che non entra.
 */
export function sanitizeDecimalInput(value:string):string {
  const text=value.replace(/[^\d.,]/g,'');
  if(groupedBy(groupSeparator()).test(text))return text.replaceAll(groupSeparator(),'');
  return limitDecimals(readDecimal(text));
}
/** Al massimo due decimali su un testo già in ordine, come quello che compone il tastierino. */
export function limitDecimals(value:string):string {
  const [whole='',fraction]=value.split(',');
  return fraction===undefined?whole:`${whole},${fraction.slice(0,2)}`;
}
/** Una percentuale non ha migliaia: "33.333" è 33,33 in ogni lingua. */
export function sanitizePercentageInput(value:string):string {
  return limitDecimals(readDecimal(value));
}
export function normalizePercentageInput(value:string):string {
  const sanitized=sanitizePercentageInput(value);
  const [whole='',fraction]=sanitized.split(',');
  if(fraction===undefined)return whole;
  const trimmed=fraction.replace(/0+$/,'');
  return trimmed?`${whole},${trimmed}`:whole;
}
export function percent(part:string,total:string):number { return BigInt(total)===0n?0:Number(BigInt(part)*1000n/BigInt(total))/10; }
const oneDecimal=numberFormat({maximumFractionDigits:1});
/** "12,5%", or "12.5%" in English. */
export const formatPercent=(value:number)=>`${oneDecimal.format(value)}%`;

export const HIDDEN_AMOUNT='••••••';
/** Dove quello intero non entra. */
export const HIDDEN_SHORT='••';

/**
 * Formats integer cents as "€1.234,56" ("€1,234.56" in English) using string
 * arithmetic only, so large balances never lose precision. `sign` prefixes "+"
 * for positive values.
 */
export function formatEuro(cents:string|bigint,hidden=false,{sign=false}:{sign?:boolean}={}):string {
  if(hidden)return HIDDEN_AMOUNT;
  const {negative,whole,decimals}=euroParts(cents);
  const prefix=negative?'−':sign&&BigInt(cents)>0n?'+':'';
  return `${prefix}€${whole}${decimals}`;
}

/** The parts of an amount, for the places that fade the cents: `decimals` starts with the separator (",56"). */
export function euroParts(cents:string|bigint){
  const value=BigInt(cents);
  const negative=value<0n;
  const absolute=negative?-value:value;
  const whole=groupDigits((absolute/100n).toString());
  const fraction=(absolute%100n).toString().padStart(2,'0');
  return {negative,whole,decimals:`${decimalSeparator()}${fraction}`};
}

/** Parses an amount kept by a field, returning 0 for empty or invalid input. */
export function safeCents(value:string):bigint {
  try{return value.trim()?BigInt(eurosToCents(value)):0n}catch{return 0n}
}

/** Like formatEuro but drops ",00" so short previews fit narrow tiles. */
export function formatEuroCompact(cents:string|bigint,hidden=false):string {
  const full=formatEuro(cents,hidden);
  return BigInt(cents)%100n===0n&&!hidden?full.slice(0,-3):full;
}
