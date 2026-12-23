import { Delete } from 'lucide-react';
import { decimalSeparator } from '../lib/language';
import { limitDecimals } from '../lib/money';
import { components as t } from '../i18n/components';

const keys=['1','2','3','4','5','6','7','8','9',',','0'] as const;

/** Numeric keypad for euro amounts; the value is the text of a field (see `money.ts`), always with a comma. */
export function Keypad({value,onChange,disabled}:{value:string;onChange:(value:string)=>void;disabled?:boolean}){
  function press(key:string){
    if(key===','&&value.includes(','))return;
    const base=value==='0'&&key!==','?'':value;
    onChange(limitDecimals(`${base||(key===','?'0':'')}${key}`));
  }
  return <div className="keypad" role="group" aria-label={t.keypad}>
    {keys.map(key=><button type="button" key={key} onClick={()=>press(key)} disabled={disabled} aria-label={key===','?t.decimalKey:key}>{key===','?decimalSeparator():key}</button>)}
    <button type="button" onClick={()=>onChange(value.slice(0,-1))} disabled={disabled} aria-label={t.eraseDigit}><Delete aria-hidden="true"/></button>
  </div>;
}
