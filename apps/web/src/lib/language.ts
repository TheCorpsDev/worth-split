import { useSyncExternalStore } from 'react';

/** Le lingue dell'app. Cambiano solo testi e formati: la valuta è sempre l'euro. */
export type Locale='it-IT'|'en-GB';
export const locales:Locale[]=['it-IT','en-GB'];
/** Il nome di ogni lingua è scritto nella lingua stessa, quindi non si traduce. */
export const localeNames:Record<Locale,string>={'it-IT':'Italiano','en-GB':'English'};

// Come per il tema: conta l'impostazione dell'account, questa copia serve alle
// schermate che si vedono prima di sapere chi è l'utente.
const STORAGE_KEY='worth-split-locale';
const listeners=new Set<()=>void>();
let current:Locale='it-IT';

export const currentLocale=():Locale=>current;
export const languageCode=(locale:Locale)=>locale==='en-GB'?'en':'it';

function readCachedLocale():Locale|null{
  try{
    const stored=window.localStorage.getItem(STORAGE_KEY);
    return stored==='it-IT'||stored==='en-GB'?stored:null;
  }catch{return null}
}
function browserLocale():Locale{
  return /^it\b/i.test(navigator.languages?.[0]??navigator.language??'')?'it-IT':'en-GB';
}
/** Il link di un'email porta la lingua di chi l'ha ricevuta; quelli senza sono di quando c'era solo l'italiano. */
function linkLocale():Locale|null{
  if(window.location.pathname!=='/reimposta-password')return null;
  const link=new URLSearchParams(window.location.hash.slice(1));
  if(!link.get('token'))return null;
  return link.get('lang')==='en'?'en-GB':'it-IT';
}

export function applyLanguage(locale:Locale,{remember=true}:{remember?:boolean}={}):void{
  document.documentElement.lang=languageCode(locale);
  if(remember){
    try{window.localStorage.setItem(STORAGE_KEY,locale)}catch{/* senza memoria la lingua vale comunque ora */}
  }
  if(locale===current)return;
  current=locale;
  listeners.forEach(notify=>notify());
}

/** Prima che React disegni qualcosa: link dell'email, poi scelta di questo dispositivo, poi lingua del browser. */
export function installLanguage():void{
  const known=linkLocale()??readCachedLocale();
  applyLanguage(known??browserLocale(),{remember:known!==null});
}

const subscribe=(notify:()=>void)=>{listeners.add(notify);return()=>{listeners.delete(notify)}};
/** Va letto alla radice (`App`): ridisegnandola, ogni schermata riprende testi e formati nella nuova lingua. */
export const useLocale=():Locale=>useSyncExternalStore(subscribe,currentLocale);

/** Una copia per lingua, creata la prima volta che serve. */
function perLocale<T>(make:(locale:Locale)=>T):()=>T{
  const made=new Map<Locale,T>();
  return ()=>{
    let value=made.get(current);
    if(value===undefined){value=make(current);made.set(current,value)}
    return value;
  };
}

/** Formato di date che segue la lingua: si può creare una volta sola, fuori dalle funzioni. */
export function dateFormat(options:Intl.DateTimeFormatOptions){
  const formatter=perLocale(locale=>new Intl.DateTimeFormat(locale,options));
  return {format:(date:Date)=>formatter().format(date),formatToParts:(date:Date)=>formatter().formatToParts(date)};
}
/** Come `dateFormat`, per numeri che non sono denaro. */
export function numberFormat(options:Intl.NumberFormatOptions){
  const formatter=perLocale(locale=>new Intl.NumberFormat(locale,options));
  return {format:(value:number)=>formatter().format(value)};
}

const separators={'it-IT':{decimal:',',group:'.'},'en-GB':{decimal:'.',group:','}} as const;
export const decimalSeparator=()=>separators[current].decimal;
export const groupSeparator=()=>separators[current].group;
/** Le migliaia di un numero intero scritto in cifre: "1.234" oppure "1,234". */
export const groupDigits=(digits:string)=>digits.replace(/\B(?=(\d{3})+(?!\d))/g,groupSeparator());
