import { useState } from 'react';

const themes=['dark','light'] as const;
const initials=(name:string)=>name.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase();

/**
 * Logo di un titolo, dal nostro server. Quando non c'è restano le iniziali, così le righe sono allineate.
 * Il foglio di stile nasconde quello dell'altro tema, che con `lazy` non viene nemmeno scaricato.
 */
export function HoldingLogo({isin,name,small=false}:{isin:string;name:string;small?:boolean}){
  const [missing,setMissing]=useState('');
  const none=missing===isin;
  return <span className={`holding-logo${small?' small':''}${none?' no-logo':''}`} aria-hidden="true">{none?initials(name):themes.map(theme=><img key={theme} className={`for-${theme}`} src={`/api/instruments/${isin}/logo?theme=${theme}`} alt="" loading="lazy" decoding="async" onError={()=>setMissing(isin)}/>)}</span>;
}
