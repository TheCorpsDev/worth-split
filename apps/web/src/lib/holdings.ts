import type { Holding } from '../types';
import { gainTenths } from './marketValue';

const QUANTITY_DECIMALS=8;

/** "12,34567" while typing: digits, one comma, at most 8 decimals. */
export function sanitizeQuantityInput(value:string):string{
  const [whole='',...fractions]=value.replace('.',',').replace(/[^\d,]/g,'').split(',');
  return fractions.length?`${whole.slice(0,9)},${fractions.join('').slice(0,QUANTITY_DECIMALS)}`:whole.slice(0,9);
}
/** The decimal string the API expects, or null when it is not a positive quantity. */
export function parseQuantity(value:string):string|null{
  const match=/^(\d*)(?:,(\d*))?$/.exec(value.trim());
  if(!match||!/[1-9]/.test(value))return null;
  const whole=(match[1]??'').replace(/^0+(?=\d)/,'')||'0';
  return match[2]?`${whole}.${match[2]}`:whole;
}
/** "12.34567" as "12,34567". */
export function formatQuantity(value:string):string{
  const [whole='0',fraction]=value.split('.');
  const grouped=whole.replace(/\B(?=(\d{3})+(?!\d))/g,'.');
  return fraction?`${grouped},${fraction}`:grouped;
}
/** The quantity as it is typed, without grouping. */
export const quantityToInput=(value:string)=>value.replace('.',',');

/** A price per share, with two decimals or up to four when they matter: "€131,03", "€5,035". */
export function formatPrice(priceEur:string):string{
  const [whole='0',fraction='']=priceEur.split('.');
  const decimals=fraction.slice(0,4).replace(/0+$/,'').padEnd(2,'0');
  return `€${whole.replace(/\B(?=(\d{3})+(?!\d))/g,'.')},${decimals}`;
}

/** "iShares Core MSCI World UCITS ETF USD (Acc)" is too long for a row: the legal part is dropped. */
export const shortInstrumentName=(name:string)=>(name.replace(/\s+UCITS\b.*$/i,'').trim()||name).slice(0,80);

/** What a quantity is worth at a price, both decimal strings, rounded to the cent. */
export function worthCents(quantity:string,priceEur:string):bigint{
  const scaled=(value:string)=>{const [whole='0',fraction='']=value.split('.');return BigInt(whole+fraction.slice(0,QUANTITY_DECIMALS).padEnd(QUANTITY_DECIMALS,'0'))};
  const centUnit=10n**BigInt(QUANTITY_DECIMALS*2-2);
  return (scaled(quantity)*scaled(priceEur)+centUnit/2n)/centUnit;
}

export function holdingGain(holding:Pick<Holding,'valueCents'|'costCents'>){
  if(holding.valueCents===null)return null;
  const value=BigInt(holding.valueCents);
  const cost=BigInt(holding.costCents);
  return {gainCents:value-cost,tenths:gainTenths(value,cost)};
}

/** Money paid into the bucket against money put into its securities. */
export function investedSummary(holdings:Pick<Holding,'costCents'>[],balanceCents:string){
  const costCents=holdings.reduce((sum,holding)=>sum+BigInt(holding.costCents),0n);
  const left=BigInt(balanceCents)-costCents;
  return {costCents,toInvestCents:left>0n?left:0n,missingCents:left<0n?-left:0n};
}

const rome={timeZone:'Europe/Rome'} as const;
const dayKey=new Intl.DateTimeFormat('en-CA',{...rome,year:'numeric',month:'2-digit',day:'2-digit'});
const dayLong=new Intl.DateTimeFormat('it-IT',{...rome,day:'numeric',month:'long'});
const hour=new Intl.DateTimeFormat('it-IT',{...rome,hour:'2-digit',minute:'2-digit'});
/** After "Prezzi" or "Prezzo": "di oggi alle 10:43", "del 22 dicembre alle 17:35". */
export function formatPriceTime(at:string,now=new Date()):string{
  const date=new Date(at);
  return `${dayKey.format(date)===dayKey.format(now)?'di oggi':formatPriceDay(at)} alle ${hour.format(date)}`;
}
export const formatPriceDay=(at:string)=>`del ${dayLong.format(new Date(at))}`;
export const latestPrice=(holdings:Pick<Holding,'pricedAt'>[])=>holdings.map(holding=>holding.pricedAt).filter((at):at is string=>at!==null).sort((a,b)=>Date.parse(b)-Date.parse(a))[0]??null;
/** A price well behind the others deserves its own date. */
export const isLate=(at:string|null,latest:string|null)=>at!==null&&latest!==null&&Date.parse(latest)-Date.parse(at)>3*86_400_000;

/** What went wrong, in words, for the calls about securities. */
export function holdingError(code:string|undefined,searching=false):string{
  switch(code){
    case 'INSTRUMENT_NOT_FOUND':return 'Nessun prezzo trovato per questo ISIN. Controllalo, oppure segui il valore a mano dalle impostazioni del bucket.';
    case 'VALIDATION_ERROR':return searching?'ISIN non valido: controlla i 12 caratteri.':'Importi non validi. Controlla e riprova.';
    case 'VALUE_IS_MANUAL':return 'Questo bucket segue il valore a mano: per usare i titoli passa ad Automatico nelle impostazioni del bucket.';
    case 'HOLDING_EXISTS':return 'Questo titolo è già nel bucket: aprilo dall’elenco per modificarlo.';
    case 'HOLDING_CHANGED':return 'I titoli sono cambiati nel frattempo. Torna indietro e controlla prima di riprovare.';
    case 'PRICE_UNAVAILABLE':return 'Il prezzo non è ancora disponibile: inserisci il numero di quote.';
    case 'RATE_LIMITED':return 'Troppe richieste. Aspetta un minuto e riprova.';
    default:return 'Operazione non riuscita. Riprova.';
  }
}
