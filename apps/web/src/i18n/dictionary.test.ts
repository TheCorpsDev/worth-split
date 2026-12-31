// @vitest-environment jsdom

import { afterEach,describe,expect,it } from 'vitest';
import { applyLanguage } from '../lib/language';
import { counted,dictionary } from './dictionary';

const modules=import.meta.glob<Record<string,unknown>>('./*.{ts,tsx}',{eager:true});
/** Uguali nelle due lingue di proposito: nomi propri, sigle, parole che in inglese si scrivono così. */
const same=new Set(['1 bucket','In 1 bucket','in 1 bucket','Bucket','+ Template','Password','password.','Backup','Admin','Account','account.','Cashback','ISIN','Home','Auto','MAX','Lime','Magenta']);

/** Ogni testo semplice di un dizionario, con il suo percorso ("labels.bucketType.saving"). */
function texts(value:unknown,path:string,found=new Map<string,string>()):Map<string,string>{
  if(typeof value==='string')found.set(path,value);
  else if(value&&typeof value==='object'&&!Array.isArray(value))for(const key of Object.keys(value))texts((value as Record<string,unknown>)[key],`${path}.${key}`,found);
  return found;
}
/** Anche le frasi con dentro un valore, chiamate con argomenti qualsiasi. */
function sentences(value:unknown,path:string,found=new Map<string,string>()):Map<string,string>{
  if(typeof value==='function'){
    for(const args of [[1,1,1,1],[2,2,2,2],['x','x','x','x']])try{
      const text=(value as (...args:unknown[])=>unknown)(...args);
      if(typeof text==='string')found.set(`${path}(${args[0]})`,text);
    }catch{/* vuole un argomento di un altro tipo: la frase si vede nei test delle schermate */}
  }else if(value&&typeof value==='object')for(const key of Object.keys(value))sentences((value as Record<string,unknown>)[key],`${path}.${key}`,found);
  return found;
}
function readAll(read:typeof texts){
  const found=new Map<string,string>();
  for(const [file,exports] of Object.entries(modules)){
    if(/dictionary|\.test\./.test(file))continue;
    for(const [name,value] of Object.entries(exports))for(const [path,text] of read(value,`${file} ${name}`))found.set(path,text);
  }
  return found;
}

describe('dictionaries',()=>{
  afterEach(()=>applyLanguage('it-IT',{remember:false}));

  it('gives the text in the language of the moment',()=>{
    const t=dictionary({it:{hello:'Ciao',many:(n:number)=>counted(n,'spesa','spese')},en:{hello:'Hello',many:n=>counted(n,'expense','expenses')}});
    expect([t.hello,t.many(1),t.many(3)]).toEqual(['Ciao','1 spesa','3 spese']);
    applyLanguage('en-GB',{remember:false});
    expect([t.hello,t.many(1),t.many(3)]).toEqual(['Hello','1 expense','3 expenses']);
  });

  it('refuses at compile time a key that is missing, or one too many',()=>{
    // @ts-expect-error manca la seconda chiave in inglese
    dictionary({it:{one:'uno',two:'due'},en:{one:'one'}});
    // @ts-expect-error c'è una chiave che in italiano non esiste
    dictionary({it:{one:'uno'},en:{one:'one',two:'two'}});
    // @ts-expect-error in inglese la frase vuole un argomento che in italiano non c'è
    dictionary({it:{one:()=>'uno'},en:{one:(name:string)=>name}});
  });

  it('is really translated, with no Italian left in the English texts',()=>{
    const italian=new Map([...readAll(texts),...readAll(sentences)]);
    applyLanguage('en-GB',{remember:false});
    const english=new Map([...readAll(texts),...readAll(sentences)]);
    expect(english.size).toBeGreaterThan(900);
    const unchanged:string[]=[],leftover:string[]=[];
    for(const [path,text] of english){
      if(text===italian.get(path)&&/\p{L}{3}/u.test(text)&&!same.has(text))unchanged.push(`${path}: ${text}`);
      if(/[àèéìòù«»]|\b(il|lo|gli|una|del|della|dei|delle|dal|nel|nella|per|che|non|più|sono|questo|questa|ogni|oggi|spese?|importo|saldo)\b/i.test(text))leftover.push(`${path}: ${text}`);
    }
    expect(unchanged).toEqual([]);
    expect(leftover).toEqual([]);
  });

  it('never separates with a middle dot',()=>{
    for(const locale of ['it-IT','en-GB'] as const){
      applyLanguage(locale,{remember:false});
      expect([...readAll(texts),...readAll(sentences)].filter(([,text])=>text.includes('·'))).toEqual([]);
    }
  });
});
