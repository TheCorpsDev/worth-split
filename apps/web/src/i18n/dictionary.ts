import { currentLocale } from '../lib/language';

/**
 * I testi di una parte dell'app nelle due lingue, uno accanto all'altro. L'italiano
 * fa da modello: una chiave che manca, o è di troppo, in inglese non passa il
 * controllo dei tipi.
 *
 * Ogni chiave dà il testo nella lingua del momento in cui si legge, quindi va
 * letta mentre si disegna: in una costante fuori dalle funzioni resterebbe ferma.
 */
export function dictionary<T extends object>(texts:{it:T;en:NoInfer<T>}):Readonly<T>{
  const live={} as T;
  for(const key of Object.keys(texts.it) as (keyof T)[]){
    Object.defineProperty(live,key,{enumerable:true,get:()=>(currentLocale()==='en-GB'?texts.en:texts.it)[key]});
  }
  return live;
}

/** "1 spesa", "3 spese". */
export const counted=(count:number,one:string,many:string)=>`${count} ${count===1?one:many}`;
