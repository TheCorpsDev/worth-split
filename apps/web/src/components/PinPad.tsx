import { useEffect,useRef,useState } from 'react';
import { Delete } from 'lucide-react';
import { PIN_LENGTH } from '../lib/pin';
import { components as t } from '../i18n/components';

const digits=['1','2','3','4','5','6','7','8','9','0'] as const;

/** Six dots and a keypad; hands over the PIN as soon as it is complete, then starts again from empty. */
export function PinPad({label,disabled,onComplete}:{label:string;disabled?:boolean;onComplete:(pin:string)=>void}){
  const [value,setValue]=useState('');
  function press(digit:string){
    if(disabled||value.length>=PIN_LENGTH)return;
    const next=value+digit;
    if(next.length<PIN_LENGTH){setValue(next);return}
    setValue('');
    onComplete(next);
  }
  const erase=()=>setValue(current=>current.slice(0,-1));
  const keys=useRef({press,erase});
  useEffect(()=>{keys.current={press,erase}});
  // The digits also work from a physical keyboard, with no field to focus.
  useEffect(()=>{
    const down=(event:KeyboardEvent)=>{
      if(event.ctrlKey||event.metaKey||event.altKey||event.repeat)return;
      if(/^\d$/.test(event.key)){event.preventDefault();keys.current.press(event.key)}
      else if(event.key==='Backspace'){event.preventDefault();keys.current.erase()}
    };
    window.addEventListener('keydown',down);
    return ()=>window.removeEventListener('keydown',down);
  },[]);
  return <div className="pin-pad">
    <div className="pin-dots" role="img" aria-label={t.pinDigits(label,value.length,PIN_LENGTH)}>{Array.from({length:PIN_LENGTH},(_,index)=><i key={index} className={index<value.length?'on':undefined}/>)}</div>
    <div className="keypad" role="group" aria-label={t.pinKeypad}>
      {digits.map(digit=><button type="button" key={digit} onClick={()=>press(digit)} disabled={disabled}>{digit}</button>)}
      <button type="button" onClick={erase} disabled={disabled||!value} aria-label={t.eraseDigit}><Delete aria-hidden="true"/></button>
    </div>
  </div>;
}
